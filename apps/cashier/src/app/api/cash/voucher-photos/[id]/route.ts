import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@kg/db";
import { getSession } from "@/lib/auth/dal";
import { dataTables } from "@kg/core/test-mode";
import { can } from "@/lib/permissions";
import { uuidSchema } from "@/lib/validation";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/cash/voucher-photos/<id>
 * The voucher photo, for anyone with access to Cash & Card, or for the person who took it.
 * Kept out of every cache.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/cash/voucher-photos/[id]">) {
  const { id } = await ctx.params;
  const session = await getSession();
  if (!session) return new Response("Not signed in", { status: 401, headers: NO_STORE });
  if (!uuidSchema.safeParse(id).success) return new Response("Not found", { status: 404, headers: NO_STORE });
  const { cashVoucherPhotos } = await dataTables();
  const [photo] = await db
    .select({ by: cashVoucherPhotos.uploadedBy, mime: cashVoucherPhotos.mime, data: cashVoucherPhotos.data })
    .from(cashVoucherPhotos)
    .where(eq(cashVoucherPhotos.id, id));
  if (!photo) return new Response("Not found", { status: 404, headers: NO_STORE });
  // Staff see only their own photos (a voucher's photo is always its owner's: see submitCash and resendVoucher).
  if (!can(session.access, "cash") && photo.by !== session.userId) return new Response("Not found", { status: 404, headers: NO_STORE });
  return new Response(Buffer.from(photo.data, "base64"), {
    headers: { ...NO_STORE, "Content-Type": photo.mime === "image/jpeg" ? "image/jpeg" : "application/octet-stream", "X-Content-Type-Options": "nosniff" },
  });
}
