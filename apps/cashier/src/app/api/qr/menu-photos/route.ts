import { and, lt, notExists, eq, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@kg/db";
import { qrMenuItems, qrMenuPhotos } from "@kg/db/schema";
import { getSession } from "@/lib/auth/dal";
import { can } from "@/lib/permissions";
import { isSameOrigin } from "@/lib/same-origin";
import { MENU_PHOTO_MAX_BYTES, photoMime } from "@kg/qr/photos";

const NO_STORE = { "Cache-Control": "private, no-store" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers: NO_STORE });

/**
 * POST /api/qr/menu-photos   (body: the JPEG or WebP bytes)
 * People with Edit on the QR menu. Stores a photo the browser already made small and returns its
 * id, which the menu item is saved with.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return error("Not signed in", 401);
  if (!can(session.access, "qr_menu", "EDIT")) return error("Forbidden", 403);
  if (!isSameOrigin(request.headers)) return error("Forbidden", 403);
  const tooLarge = "This photo is too large. Try a smaller one.";
  if (Number(request.headers.get("content-length") ?? 0) > MENU_PHOTO_MAX_BYTES) return error(tooLarge, 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MENU_PHOTO_MAX_BYTES) return error(tooLarge, 413);
  const mime = photoMime(bytes);
  if (!mime) return error("Only photos (JPEG or WebP) can be used.", 415);
  // Photos uploaded more than a day ago that no item was saved with.
  const used = db.select({ id: qrMenuItems.id }).from(qrMenuItems).where(eq(qrMenuItems.photoId, qrMenuPhotos.id));
  await db.delete(qrMenuPhotos).where(and(lt(qrMenuPhotos.createdAt, sql`now() - interval '1 day'`), notExists(used)));
  const [row] = await db
    .insert(qrMenuPhotos)
    .values({ mime, bytes: bytes.length, data: Buffer.from(bytes).toString("base64"), uploadedBy: session.userId })
    .returning({ id: qrMenuPhotos.id });
  return Response.json({ id: row!.id }, { headers: NO_STORE });
}
