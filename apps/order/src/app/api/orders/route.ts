import type { NextRequest } from "next/server";
import { guestCard, HISTORY_MAX } from "@kg/qr/guest-history";
import { getGuestOrders } from "@kg/qr/orders";

/**
 * GET /api/orders → { version, now, orders }: the orders a guest's browser keeps in its history, as they are now
 * (`orders` null: nothing changed since `x-seen`). `x-orders` names them, each with its secret, as "id.key,id.key":
 * in a header, so the secrets aren't in the address that servers and browsers log.
 */
export async function GET(request: NextRequest) {
  const refs = (request.headers.get("x-orders") ?? "")
    .split(",")
    .slice(0, HISTORY_MAX)
    .map((ref) => {
      const [id = "", key = ""] = ref.split(".");
      return { id, key };
    });
  const { version, orders } = await getGuestOrders(refs, request.headers.get("x-seen"));
  return Response.json({ version, now: Date.now(), orders: orders?.map(guestCard) ?? null }, { headers: { "Cache-Control": "private, no-store" } });
}
