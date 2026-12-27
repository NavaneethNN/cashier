import { after } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { can } from "@/lib/permissions";
import { qrBoardVersion } from "@kg/qr/orders";
import { paymentUpkeep } from "@kg/qr/payment-safety";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/qr/live → { version }: the stamp of the QR orders the staff screens show (staff
 * Orders, office Orders, QR sales). For whoever may view orders or QR sales.
 * The screens ask every few seconds and reload only when the stamp changes. Behind the answer, at
 * most once a minute, online payments whose order never arrived are looked for.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401, headers: NO_STORE });
  if (!can(session.access, "qr_orders") && !can(session.access, "qr_sales")) {
    return Response.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  }
  after(paymentUpkeep);
  return Response.json({ version: await qrBoardVersion() }, { headers: NO_STORE });
}
