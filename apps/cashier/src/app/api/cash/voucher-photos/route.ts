import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@kg/db";
import { getSession } from "@/lib/auth/dal";
import { getCashHome, hasOwnCash } from "@/lib/data/cash";
import { dataTables } from "@kg/core/test-mode";
import { isSameOrigin } from "@/lib/same-origin";
import { PHOTO_MAX_BYTES, PHOTO_MAX_SIDE, photoRefusal } from "@kg/core/vouchers";

const NO_STORE = { "Cache-Control": "private, no-store" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers: NO_STORE });

/** Photos one person may have uploaded and not yet put on a voucher, per day (retakes included). */
const MAX_LOOSE_PER_DAY = 40;
/** Photos never put on a voucher are deleted after this many days. */
const LOOSE_DAYS = 3;

/**
 * POST /api/cash/voucher-photos   (body: the JPEG bytes, Content-Type image/jpeg)
 * People who declare their own cash. Stores a voucher photo taken with the app's own camera screen
 * and returns its id, which the cash form puts on the voucher. There is no
 * file picker in the app; the photo comes straight from the camera.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return error("Not signed in", 401);
  if (!hasOwnCash(session, await getCashHome(session))) return error("Forbidden", 403);
  // Same-site only: the camera screen posts from this app.
  if (!isSameOrigin(request.headers)) return error("Forbidden", 403);
  if (request.headers.get("content-type") !== "image/jpeg") return error("Only photos taken with the camera here are accepted.", 415);
  if (Number(request.headers.get("content-length") ?? 0) > PHOTO_MAX_BYTES) return error("The photo is too large. Take it again.", 413);

  const bytes = new Uint8Array(await request.arrayBuffer());
  const refusal = photoRefusal(bytes);
  if (refusal) return error(refusal, 400);
  const width = Number(request.headers.get("x-photo-width"));
  const height = Number(request.headers.get("x-photo-height"));
  const size = (n: number) => (Number.isInteger(n) && n > 0 && n <= PHOTO_MAX_SIDE ? n : null);

  const { cashVoucherPhotos, cashVouchers } = await dataTables();
  const loose = and(
    eq(cashVoucherPhotos.uploadedBy, session.userId),
    sql`NOT EXISTS (SELECT 1 FROM ${cashVouchers} v WHERE v.photo_id = ${cashVoucherPhotos.id} OR v.previous_photo_ids @> jsonb_build_array((${cashVoucherPhotos.id})::text))`,
  );
  const now = Date.now();
  // Tidy this person's photos that never went on a voucher.
  await db.delete(cashVoucherPhotos).where(and(loose, lt(cashVoucherPhotos.createdAt, new Date(now - LOOSE_DAYS * 86_400_000))));
  const [{ n }] = await db
    .select({ n: count() })
    .from(cashVoucherPhotos)
    .where(and(loose, gte(cashVoucherPhotos.createdAt, new Date(now - 86_400_000))));
  if (n >= MAX_LOOSE_PER_DAY) return error("Too many photos taken today. Submit your cash with the ones you have, or ask the duty officer.", 429);

  const [row] = await db
    .insert(cashVoucherPhotos)
    .values({
      uploadedBy: session.userId,
      mime: "image/jpeg",
      bytes: bytes.length,
      width: size(width),
      height: size(height),
      data: Buffer.from(bytes).toString("base64"),
    })
    .returning({ id: cashVoucherPhotos.id });
  return Response.json({ id: row.id }, { headers: NO_STORE });
}
