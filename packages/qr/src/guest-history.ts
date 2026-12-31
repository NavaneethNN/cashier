import { orderPlace } from "./order-place";
import type { OrderStatus } from "./order-status";
import type { OrderView } from "./orders";
import type { Delivery } from "./seats";

/*
 * A guest's order history. There is no sign-in: the guest's own browser keeps which orders were made in it, each
 * with its secret, for HISTORY_HOURS (apps/order/src/lib/order-history.ts). What an order holds and how far it is
 * always comes from the server, which answers only for the right secret and only for orders of those last hours.
 */

export const HISTORY_HOURS = 4;
export const HISTORY_MS = HISTORY_HOURS * 3600_000;
/** More than one phone can order in that time (the limits in ./orders.ts); a longer list isn't a guest's. */
export const HISTORY_MAX = 100;

/** An order as the guest's history shows it. */
export type GuestOrderCard = {
  id: string;
  number: number;
  status: OrderStatus;
  delivery: Delivery;
  /** "Screen 2 · Seat F12" */
  where: string;
  /** "At the interval (7:40 pm)", when it isn't brought right away. */
  when: string | null;
  placedAt: string;
  items: { name: string; quantity: number }[];
  paidPaise: number;
  /** Cash the guest must get back for what was cancelled, and whether they have it. */
  refund: { paise: number; given: boolean } | null;
};

/** Only what the guest may see: no phone number, no staff names, no payment ids. */
export function guestCard(o: OrderView): GuestOrderCard {
  const place = orderPlace(o);
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    delivery: o.delivery,
    where: place.where,
    when: o.delivery === "interval" ? place.when : null,
    placedAt: o.createdAt.toISOString(),
    items: o.items.map((i) => ({ name: i.name, quantity: i.quantity })),
    paidPaise: o.subtotalPaise - o.discountPaise,
    refund: o.refund && { paise: o.refund.paise, given: o.refund.given },
  };
}

/** Something about it can still change for the guest: it is on its way, or they have cash to collect. */
export const stillOpen = (o: Pick<GuestOrderCard, "status" | "refund">): boolean =>
  (o.status !== "served" && o.status !== "cancelled") || o.refund?.given === false;
