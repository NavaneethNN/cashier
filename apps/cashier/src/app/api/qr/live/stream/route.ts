import { getSession } from "@/lib/auth/dal";
import { can } from "@/lib/permissions";
import { liveStream } from "@kg/qr/live-stream";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/qr/live/stream → a push stream for the staff QR screens (staff Orders, office Orders, QR
 * sales): tells them the moment any QR order, refund or the QR setting changes, so they check
 * /api/qr/live at once (see packages/qr/src/live-stream.ts). Same access as /api/qr/live.
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401, headers: NO_STORE });
  if (!can(session.access, "qr_orders") && !can(session.access, "qr_sales")) {
    return Response.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  }
  return liveStream(request.signal, () => true);
}
