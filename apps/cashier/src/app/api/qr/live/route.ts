import { after } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { qrCaps } from "@/lib/auth/qr";
import { can } from "@/lib/permissions";
import { qrBoardVersion } from "@kg/qr/orders";
import { paymentUpkeep } from "@kg/qr/payment-safety";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/qr/live → { version }: the stamp of the QR orders the staff screens show (kitchen,
 * counter, orders board, QR sales). Signed in, with QR work in their role or access to QR orders.
 * The screens ask every few seconds and reload only when the stamp changes. Behind the answer, at
 * most once a minute, online payments whose order never arrived are looked for.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401, headers: NO_STORE });
  const caps = qrCaps(session);
  if (!caps.prepares && !caps.handsOver && !caps.takesPayments && !can(session.access, "qr_orders")) {
    return Response.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  }
  after(paymentUpkeep);
  return Response.json({ version: await qrBoardVersion() }, { headers: NO_STORE });
}
