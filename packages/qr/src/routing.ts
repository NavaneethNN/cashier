/**
 * Which section gets which part of a QR order, and how the parts move together. Pure.
 *
 * Routing: each line goes to the section serving the guest's row (Admin → Screens) when that
 * section makes the item (Admin → QR menu), else to one that does. An order is then split into
 * one part per section, as Srimurugan's kitchen stations do.
 *
 * Workflow (Admin → Settings), copied onto the order when it is placed:
 * - `parts`: the section serving the seat delivers the whole order. Another section making something in
 *   it gets a request for those items and marks them ready; the serving section fetches them.
 * - `single`: one status for the whole order; only the tickets are split.
 * - `separate`: each section makes and hands over its own part.
 */
import { QrInputError } from "./errors";
import { type OrderStatus } from "./order-status";
import { compareRows, ROW_NAME, splitSeat, type Delivery, type SeatRow } from "./seats";

export const WORKFLOWS = ["parts", "single", "separate"] as const;
export type Workflow = (typeof WORKFLOWS)[number];
export const isWorkflow = (v: unknown): v is Workflow => typeof v === "string" && (WORKFLOWS as readonly string[]).includes(v);

export const WORKFLOW_LABEL: Record<Workflow, { title: string; text: string }> = {
  parts: {
    title: "The section serving the seat delivers everything",
    text: "Items made elsewhere are sent to that section, like pizza to the Lobby. It marks them ready, and the serving section picks them up and delivers the whole order.",
  },
  single: {
    title: "One status for the whole order",
    text: "Each section gets its own ticket, but accepting moves the whole order, and the section serving the seat delivers it.",
  },
  separate: {
    title: "Each section delivers its own part",
    text: "Every section makes its items and hands them to the guest itself. The guest can get two deliveries.",
  },
};

/* ---------------- rows → section ---------------- */

/** Rows `from` to `to` of a screen are served by a section. */
export type RowSection = { from: string; to: string; sectionId: string };

const rowsInOrder = (from: unknown, to: unknown) =>
  typeof from === "string" && typeof to === "string" && ROW_NAME.test(from) && ROW_NAME.test(to) && compareRows(from, to) <= 0;
/** `row` is one of rows `r.from` to `r.to`. */
const inRange = (row: string, r: RowSection) => compareRows(row, r.from) >= 0 && compareRows(row, r.to) <= 0;

/** Stored JSON ranges, with anything malformed dropped. */
export function cleanRowSections(raw: unknown): RowSection[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is RowSection => rowsInOrder(r?.from, r?.to) && typeof r?.sectionId === "string" && r.sectionId !== "")
    .map((r) => ({ from: r.from, to: r.to, sectionId: r.sectionId }));
}

/** Checks ranges typed for a screen: rows it has, in order, and no row twice. Sorted by row. */
export function checkRowSections(ranges: readonly RowSection[], rows: readonly SeatRow[]): RowSection[] {
  const names = new Set(rows.map((r) => r.row));
  const sorted = [...ranges].sort((a, b) => compareRows(a.from, b.from));
  for (const [i, r] of sorted.entries()) {
    const label = r.from === r.to ? `Row ${r.from}` : `Rows ${r.from} to ${r.to}`;
    if (!names.has(r.from) || !names.has(r.to)) throw new QrInputError(`${label}: this screen has no row ${names.has(r.from) ? r.to : r.from}.`);
    if (compareRows(r.from, r.to) > 0) throw new QrInputError(`${label} goes backwards.`);
    if (!r.sectionId) throw new QrInputError(`${label}: pick the section.`);
    const before = sorted[i - 1];
    if (before && compareRows(r.from, before.to) <= 0) throw new QrInputError(`Row ${r.from} is in two ranges.`);
  }
  return sorted.map((r) => ({ from: r.from, to: r.to, sectionId: r.sectionId }));
}

export type ScreenServing = { rowSections: readonly RowSection[]; serveSectionId: string | null };

/** The section serving a seat ("F12", "AA3"), or the screen's main section (also for orders collected at the counter). */
export function servingSection(screen: ScreenServing, seat: string | null, active: ReadonlySet<string>): string | null {
  const row = seat ? splitSeat(seat)?.row : undefined;
  const range = row ? screen.rowSections.find((r) => inRange(row, r) && active.has(r.sectionId)) : undefined;
  if (range) return range.sectionId;
  return screen.serveSectionId && active.has(screen.serveSectionId) ? screen.serveSectionId : null;
}

/* ---------------- items → section ---------------- */

/**
 * Where a line goes. `makes`: the sections that make the item (none: every section does).
 * `order`: the active sections in display order, so a choice between several is always the same.
 */
export function routeItem(makes: readonly string[], serving: string | null, main: string | null, order: readonly string[]): string | null {
  const able = makes.filter((id) => order.includes(id));
  if (able.length === 0) return serving;
  if (serving && able.includes(serving)) return serving;
  if (main && able.includes(main)) return main;
  return order.find((id) => able.includes(id)) ?? null;
}

/** Section id → the section that takes orders for its items (the Kitchen's through the Lobby). */
export type HandledBy = Record<string, string>;

/** Stored choices, sorted, without anything malformed and without chains (the Kitchen through the Lobby through the Lounge) or sections without deliveries. */
export function cleanHandledBy(raw: unknown, noDeliveries: readonly string[] = []): HandledBy {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const pairs = Object.entries(raw).filter(
    (e): e is [string, string] => typeof e[1] === "string" && e[1] !== "" && e[0] !== e[1] && !noDeliveries.includes(e[0]) && !noDeliveries.includes(e[1]),
  );
  const from = new Set(pairs.map(([id]) => id));
  return Object.fromEntries(pairs.filter(([, to]) => !from.has(to)).sort(([a], [b]) => a.localeCompare(b)));
}

/** A stored list of section ids: each once, sorted. */
export const cleanSectionIds = (raw: unknown): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((id): id is string => typeof id === "string" && id !== ""))].sort() : [];

/** Where a role's own order sections are kept, inside its `permissions`. */
export const ORDER_SECTIONS_KEY = "qr_order_sections";

/** The sections a role is tied to for QR orders (Admin → Roles), from its stored permissions. None: the person's section that day, or every section for the office. */
export const roleOrderSections = (permissions: unknown): string[] =>
  permissions && typeof permissions === "object" && (permissions as Record<string, unknown>).qr_orders
    ? cleanSectionIds((permissions as Record<string, unknown>)[ORDER_SECTIONS_KEY])
    : [];

/** The same for one person: their own choice (`users.access_changes`), else their role's. */
export function personOrderSections(permissions: unknown, changes: unknown): string[] {
  const own = changes && typeof changes === "object" ? (changes as Record<string, unknown>).orderSections : undefined;
  return Array.isArray(own) ? cleanSectionIds(own) : roleOrderSections(permissions);
}

/**
 * The sections someone gets orders for: the ones their role is tied to, whatever the Duty Roster
 * says, else where they are today. `placed` is empty on a week off (no orders), undefined for someone not on the roster.
 */
export const ownSections = (tied: readonly string[], placed: readonly string[] | undefined): readonly string[] =>
  tied.length > 0 && placed?.length !== 0 ? tied : (placed ?? []);

/** The section whose Orders screen shows a section's items. */
export const handlerOf = (sectionId: string | null, handledBy: HandledBy, active?: ReadonlySet<string>): string | null => {
  const to = sectionId === null ? undefined : handledBy[sectionId];
  return to && (!active || active.has(to)) ? to : sectionId;
};

/** Numbers the parts of an order: one per section, the section serving the seat first. */
export function splitParts<T extends { sectionId: string | null }>(
  lines: readonly T[],
  serving: string | null,
): { lines: (T & { partNo: number })[]; parts: { partNo: number; sectionId: string | null }[] } {
  const ids = [...new Set(lines.map((l) => l.sectionId))].sort((a, b) => Number(b === serving) - Number(a === serving));
  const no = new Map(ids.map((id, i) => [id, i + 1]));
  return {
    lines: lines.map((l) => ({ ...l, partNo: no.get(l.sectionId)! })),
    parts: ids.map((sectionId, i) => ({ partNo: i + 1, sectionId })),
  };
}

/* ---------------- parts → the order's status ---------------- */

const RANK: Record<OrderStatus, number> = { placed: 0, accepted: 1, preparing: 2, ready: 3, served: 4, cancelled: 5 };

/**
 * Where an order stands from its parts: ready or delivered only when every part is; otherwise
 * as far as the furthest part that is still being made, so the guest sees "Being prepared" as
 * soon as one section starts.
 */
export function combinedStatus(parts: readonly OrderStatus[]): OrderStatus {
  const live = parts.filter((s) => s !== "cancelled");
  if (live.length === 0) return parts.length ? "cancelled" : "placed";
  const least = live.reduce((a, b) => (RANK[b] < RANK[a] ? b : a));
  if (RANK[least] >= RANK.ready) return least;
  const most = live.reduce((a, b) => (RANK[b] > RANK[a] ? b : a));
  return RANK[most] >= RANK.preparing ? "preparing" : most;
}

/* ---------------- what each section's screen shows ---------------- */

type Part = { partNo: number; sectionId: string | null; status: OrderStatus; pickedUpAt?: Date | null };
type Routed = { status: OrderStatus; delivery: Delivery; workflow: Workflow; serveSectionId: string | null; parts: readonly Part[] };
/** Lines with no section are everybody's, so an order is never lost between sections. */
export const mine = (sectionId: string | null, section: string | null) => section === null || sectionId === null || sectionId === section;

const isDone = (s: OrderStatus) => RANK[s] >= RANK.ready;

/** Parts another section makes for the one delivering the whole order: they are requested, then fetched. */
export const requestedParts = <P extends Part>(o: { workflow: Workflow; serveSectionId: string | null; parts: readonly P[] }): P[] =>
  o.workflow !== "parts" || o.serveSectionId === null ? [] : o.parts.filter((p) => p.sectionId !== null && p.sectionId !== o.serveSectionId);

/** The parts to wait for before the whole order can be delivered: not accepted yet, or not done by another section (`parts`). */
export function unfinishedParts<P extends Part>(o: { workflow: Workflow; serveSectionId: string | null; parts: readonly P[] }): P[] {
  if (o.workflow === "separate") return [];
  const requested = requestedParts(o);
  return o.parts.filter((p) => p.status === "placed" || (!isDone(p.status) && requested.includes(p)));
}

/**
 * The one button of a card.
 * - `accept`: start preparing.
 * - `done`: this part is ready, for the section that delivers the order.
 * - `pickup`: the delivering section fetched what other sections made; the whole order is ready.
 * - `call`: tell the guest to collect it.
 * - `deliver`: the guest has it.
 * - `wait`: another section's turn (`waitingOn`).
 */
export type Step = "accept" | "done" | "pickup" | "call" | "deliver" | "wait";
/** `new` and `making` are the two columns; `elsewhere`: ready here, for another section to fetch. */
export type Stage = "new" | "making" | "elsewhere" | "done";

/**
 * One card on the Orders screen of a section: a whole order (`partNo` null), or one section's part of it.
 * `makes`: the parts this section prepares. `hands`: it delivers this to the guest.
 * `stepParts`: the parts its button moves.
 */
export type OrderCard<O> = {
  order: O;
  partNo: number | null;
  makes: number[];
  hands: boolean;
  stage: Stage;
  step: Step | null;
  stepParts: number[];
  waitingOn: (string | null)[];
};

function cardOf<O extends Routed>(o: O, partNo: number | null, makes: number[], hands: boolean, pickupStep: boolean): OrderCard<O> {
  const card = (stage: Stage, step: Step | null, parts: readonly Part[] = [], waitingOn: (string | null)[] = []) => ({
    order: o,
    partNo,
    makes,
    hands,
    stage,
    step,
    stepParts: parts.map((p) => p.partNo),
    waitingOn,
  });
  if (o.status === "served" || o.status === "cancelled") return card("done", null);
  const own = o.parts.filter((p) => makes.includes(p.partNo));
  const placed = (o.workflow === "single" ? o.parts : own).filter((p) => p.status === "placed");
  if (placed.length > 0) return card("new", "accept", placed);
  if (!hands) {
    if (o.workflow === "single") return card("making", "wait", [], [o.serveSectionId]);
    const todo = own.filter((p) => !isDone(p.status));
    if (todo.length > 0) return card("making", "done", todo);
    return card(own.every((p) => p.pickedUpAt) ? "done" : "elsewhere", null);
  }
  const unfinished = unfinishedParts(o);
  if (unfinished.length > 0) {
    const here = unfinished.filter((p) => makes.includes(p.partNo));
    return here.length > 0 ? card("making", "done", here) : card("making", "wait", [], [...new Set(unfinished.map((p) => p.sectionId))]);
  }
  const toFetch = pickupStep ? requestedParts(o).filter((p) => !p.pickedUpAt) : [];
  if (toFetch.length > 0) return card("making", "pickup", toFetch, [...new Set(toFetch.map((p) => p.sectionId))]);
  const giving = partNo === null ? o.parts : own;
  const uncalled = o.delivery === "collect" ? giving.filter((p) => !isDone(p.status)) : [];
  return uncalled.length > 0 ? card("making", "call", uncalled) : card("making", "deliver", giving);
}

/**
 * The Orders screen of a section (null: every section). The section serving the seat has the whole
 * order, another section only the part it makes. When sections deliver separately, each part is its
 * own card, for the section making it. `pickupStep`: ask to confirm fetching other sections' items.
 */
export function orderCards<O extends Routed>(orders: readonly O[], section: string | null, pickupStep = true): OrderCard<O>[] {
  return orders.flatMap((o): OrderCard<O>[] => {
    const makes = o.parts.filter((p) => mine(p.sectionId, section)).map((p) => p.partNo);
    if (o.workflow === "separate") {
      if (o.parts.length < 2) return makes.length ? [cardOf(o, null, makes, true, pickupStep)] : [];
      return o.parts
        .filter((p) => makes.includes(p.partNo) && p.status !== "served" && p.status !== "cancelled")
        .map((p) => cardOf(o, p.partNo, [p.partNo], true, pickupStep));
    }
    if (mine(o.serveSectionId, section)) return [cardOf(o, null, makes, true, pickupStep)];
    if (o.parts.length < 2) return makes.length ? [cardOf(o, null, makes, false, pickupStep)] : [];
    return makes.map((n) => cardOf(o, n, [n], false, pickupStep));
  });
}

/** Where items requested from another section stand, as the delivering section sees it. */
export type RequestState = "sent" | "making" | "ready" | "fetched";
export const requestState = (p: Part): RequestState =>
  p.status === "placed" ? "sent" : !isDone(p.status) ? "making" : p.pickedUpAt || p.status === "served" ? "fetched" : "ready";
export const requestText = (state: RequestState, section: string) =>
  ({ sent: `Sent to ${section}`, making: `${section} is preparing`, ready: `Ready: pick up at ${section}`, fetched: `Picked up from ${section}` })[state];
