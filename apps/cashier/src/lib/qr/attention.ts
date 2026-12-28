/** The QR orders someone must act on now: what rings on the Orders screen, and is announced on the other screens. Pure. */
import type { OrderView } from "@kg/qr/orders";
import { type OrderCard, orderCards, requestedParts } from "@kg/qr/routing";
import type { QrSetting } from "@kg/qr/settings";
import { asRequest, destination, forFloor } from "./order-view";

type Card = OrderCard<OrderView>;
type Options = Pick<QrSetting, "pickupStep" | "hideGuest">;

export const keyOf = (c: Card) => `${c.order.id}:${c.partNo ?? 0}`;

/** The cards of a section's Orders screen (null: every section), with only what it may show of the guest. */
export const floorCards = (orders: readonly OrderView[], section: string | null, { pickupStep, hideGuest }: Options): Card[] =>
  orderCards(orders.map(forFloor), section, pickupStep)
    // What another section delivers reaches this screen without the guest, unless Settings shows them.
    .map((c) => (hideGuest && !c.hands && c.order.workflow === "parts" ? { ...c, order: asRequest(c.order, c.makes) } : c));

/** Waiting to be accepted. */
export const isWaiting = (c: Card) => c.stage === "new";
/** The other sections are done: this one fetches it now. */
export const isReady = (c: Card, { pickupStep }: Pick<Options, "pickupStep">) => c.step === "pickup" || (!pickupStep && c.step === "deliver" && requestedParts(c.order).length > 0);

export type Attention = { key: string; kind: "new" | "ready"; number: number; place: string; section: string | null };

/** For the sections given (null: every one), oldest first, each order once. */
export function attentionFor(orders: readonly OrderView[], sections: readonly string[] | null, options: Options): Attention[] {
  const found = new Map<string, Attention>();
  for (const section of sections ?? [null]) {
    for (const c of floorCards(orders, section, options)) {
      const kind = isWaiting(c) ? "new" : isReady(c, options) ? "ready" : null;
      if (!kind) continue;
      const { label, big } = destination(c.order);
      const key = `${kind}:${keyOf(c)}`;
      if (!found.has(key)) found.set(key, { key, kind, number: c.order.number, place: `${label} ${big}`, section });
    }
  }
  return [...found.values()].sort((a, b) => a.number - b.number);
}
