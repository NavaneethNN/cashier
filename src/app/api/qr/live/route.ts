import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { qrCaps } from "@/lib/auth/qr";
import { can } from "@/lib/permissions";
import { qrBoardVersion, qrGuestVersion } from "@/lib/qr/orders";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/qr/live → { version }: the stamp of the QR orders the staff screens show (kitchen,
 * counter, orders board, QR sales). Signed in, with QR work in their role or access to QR orders.
 * GET /api/qr/live?order=<id>&k=<key> → { version }: one guest's order, for their tracker.
 * The screens ask every few seconds and reload only when the stamp changes.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const order = params.get("order");
  if (order !== null) {
    const version = await qrGuestVersion(order, params.get("k") ?? "");
    return version === null ? Response.json({ error: "Not found" }, { status: 404, headers: NO_STORE }) : Response.json({ version }, { headers: NO_STORE });
  }
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401, headers: NO_STORE });
  const caps = qrCaps(session);
  if (!caps.prepares && !caps.handsOver && !caps.takesPayments && !can(session.access, "qr_orders")) {
    return Response.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  }
  return Response.json({ version: await qrBoardVersion() }, { headers: NO_STORE });
}
