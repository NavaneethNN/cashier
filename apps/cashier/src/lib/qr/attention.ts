/** The QR orders someone must act on now: what rings on the Orders screen, and is announced on the other screens. Pure. */
import { type BatchRun, type BatchState, type BatchWindow, groupBySection, windowKey } from "@kg/qr/batches";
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
export const isReady = (c: Card, { pickupStep }: Pick<Options, "pickupStep">) =>
  c.step === "pickup" || (!pickupStep && c.step === "deliver" && requestedParts(c.order).length > 0);

/** An Interval Mode or timer mode group of one section's cards. `printed`: its KOTs printed at least once. */
export type BatchGroup = { key: string; sectionId: string; window: BatchWindow; state: BatchState; cards: Card[]; printed: boolean };
export type Batching = { runs: readonly BatchRun[]; now: Date; printed?: ReadonlySet<string> };

/** Cards still to act on: a card whose part is done and fetched has nothing left here. */
const live = (c: Card) => c.stage !== "done";

/**
 * A screen's cards split into the groups of Interval Mode and timer mode, and the rest (the normal
 * flow, which rings and prints one by one). With one section, its groups. With every section (the
 * office, `section` null), each section's groups as that section sees them; an order in any group
 * is left out of the rest, since its group shows it.
 */
export function boardBatches(
  orders: readonly OrderView[],
  section: string | null,
  options: Options,
  batching: Batching | null,
): { batches: BatchGroup[]; rest: Card[] } {
  const all = floorCards(orders, section, options).filter(live);
  if (!batching || batching.runs.length === 0) return { batches: [], rest: all };
  const group = (sectionId: string, cards: Card[]) => {
    const { batches, rest } = groupBySection(cards, batching.runs, sectionId, batching.now, (c) => new Date(c.order.createdAt), isWaiting);
    return {
      rest,
      batches: batches.map((b): BatchGroup => ({ ...b, sectionId, key: windowKey(b.window), printed: batching.printed?.has(windowKey(b.window)) ?? false })),
    };
  };
  if (section !== null) return group(section, all);
  const sectionIds = [...new Set(batching.runs.map((r) => r.sectionId))];
  const batches = sectionIds.flatMap((id) => group(id, floorCards(orders, id, options).filter(live)).batches);
  const grouped = new Set(batches.flatMap((b) => b.cards.map((c) => c.order.id)));
  return { batches: batches.sort((a, b) => a.window.from.getTime() - b.window.from.getTime()), rest: all.filter((c) => !grouped.has(c.order.id)) };
}

/** The cards of closed groups that wait for a pick up: these still ring once. */
export const batchPickups = (batches: readonly BatchGroup[], options: Pick<Options, "pickupStep">) =>
  batches.filter((b) => b.window.closed).flatMap((b) => b.cards.filter((c) => !isWaiting(c) && isReady(c, options)));

/** What makes a group ring again: closed with orders still to accept (more come in late: a new key). */
export const batchAlertKey = (b: BatchGroup) => `batch:${b.key}:${b.cards.filter(isWaiting).length}`;

export type Attention = { key: string; kind: "new" | "ready" | "batch"; number: number; place: string; section: string | null };

/**
 * For the sections given (null: every one), oldest first, each order once. Orders in an Interval
 * Mode or timer mode group don't count one by one: a closed group with orders to accept counts once
 * (`batch`, its `number` is how many orders).
 */
export function attentionFor(
  orders: readonly OrderView[],
  sections: readonly string[] | null,
  options: Options,
  batching: Batching | null = null,
): Attention[] {
  const found = new Map<string, Attention>();
  for (const section of sections ?? [null]) {
    const { batches, rest } = boardBatches(orders, section, options, batching);
    for (const b of batches) {
      if (b.state !== "ready") continue;
      const key = batchAlertKey(b);
      const n = b.cards.filter(isWaiting).length;
      if (!found.has(key))
        found.set(key, { key, kind: "batch", number: n, place: `${n} ${n === 1 ? "order" : "orders"} to accept and print`, section: b.sectionId });
    }
    // Once a group has closed, its orders are called for pick up like any other.
    const closed = batches.filter((b) => b.window.closed).flatMap((b) => b.cards.filter((c) => !isWaiting(c)));
    for (const c of [...rest, ...closed]) {
      const kind = isWaiting(c) ? "new" : isReady(c, options) ? "ready" : null;
      if (!kind) continue;
      const { label, big } = destination(c.order);
      const key = `${kind}:${keyOf(c)}`;
      if (!found.has(key)) found.set(key, { key, kind, number: c.order.number, place: `${label} ${big}`, section });
    }
  }
  const rank = (a: Attention) => (a.kind === "batch" ? 0 : 1);
  // Groups first, oldest first (as found); then orders by number.
  return [...found.values()].sort((a, b) => rank(a) - rank(b) || (a.kind === "batch" ? 0 : a.number - b.number));
}
