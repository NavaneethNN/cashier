/**
 * Which section gets which part of a QR order, and how the parts move together. Pure.
 *
 * Routing: each line goes to the section serving the guest's row (Admin → Screens) when that
 * section makes the item (Admin → QR menu), else to one that does. An order is then split into
 * one part per section, as Srimurugan's kitchen stations do.
 *
 * Workflow (Admin → Settings), copied onto the order when it is placed:
 * - `parts`: each section marks its own part ready; the order is ready once every part is, and is
 *   handed over whole by the section serving the seat.
 * - `single`: one status for the whole order; only the tickets are split.
 * - `separate`: each section makes and hands over its own part.
 */
import { QrInputError } from "./errors";
import { type OrderStatus } from "./order-status";
import type { SeatRow } from "./seats";

export const WORKFLOWS = ["parts", "single", "separate"] as const;
export type Workflow = (typeof WORKFLOWS)[number];
export const isWorkflow = (v: unknown): v is Workflow => typeof v === "string" && (WORKFLOWS as readonly string[]).includes(v);

export const WORKFLOW_LABEL: Record<Workflow, { title: string; text: string }> = {
  parts: { title: "Each section marks its part ready", text: "The order is ready when every section is done. The section serving the seat hands it over in one go." },
  single: { title: "One status for the whole order", text: "Each section gets its own ticket, but accepting or marking ready moves the whole order." },
  separate: { title: "Each section delivers its own part", text: "Every section makes its items and hands them to the guest itself. The guest can get two deliveries." },
};

/* ---------------- rows → section ---------------- */

/** Rows `from` to `to` of a screen are served by a section. */
export type RowSection = { from: string; to: string; sectionId: string };

const ROW = /^[A-Z]$/;

/** Stored JSON ranges, with anything malformed dropped. */
export function cleanRowSections(raw: unknown): RowSection[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is RowSection => ROW.test(r?.from ?? "") && ROW.test(r?.to ?? "") && r.from <= r.to && typeof r?.sectionId === "string" && r.sectionId !== "")
    .map((r) => ({ from: r.from, to: r.to, sectionId: r.sectionId }));
}

/** Checks ranges typed for a screen: rows it has, in order, and no row twice. Sorted by row. */
export function checkRowSections(ranges: readonly RowSection[], rows: readonly SeatRow[]): RowSection[] {
  const names = new Set(rows.map((r) => r.row));
  const sorted = [...ranges].sort((a, b) => a.from.localeCompare(b.from));
  for (const [i, r] of sorted.entries()) {
    const label = r.from === r.to ? `Row ${r.from}` : `Rows ${r.from} to ${r.to}`;
    if (!names.has(r.from) || !names.has(r.to)) throw new QrInputError(`${label}: this screen has no row ${names.has(r.from) ? r.to : r.from}.`);
    if (r.from > r.to) throw new QrInputError(`${label} goes backwards.`);
    if (!r.sectionId) throw new QrInputError(`${label}: pick the section.`);
    const before = sorted[i - 1];
    if (before && r.from <= before.to) throw new QrInputError(`Row ${r.from} is in two ranges.`);
  }
  return sorted.map((r) => ({ from: r.from, to: r.to, sectionId: r.sectionId }));
}

export type ScreenServing = { rowSections: readonly RowSection[]; serveSectionId: string | null };

/** The section serving a seat ("F12"), or the screen's main section (also for orders collected at the counter). */
export function servingSection(screen: ScreenServing, seat: string | null, active: ReadonlySet<string>): string | null {
  const row = seat?.[0];
  const range = row ? screen.rowSections.find((r) => row >= r.from && row <= r.to && active.has(r.sectionId)) : undefined;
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

/** Numbers the parts of an order: one per section, the section serving the seat first. */
export function splitParts<T extends { sectionId: string | null }>(lines: readonly T[], serving: string | null): { lines: (T & { partNo: number })[]; parts: { partNo: number; sectionId: string | null }[] } {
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
 * Where an order stands from its parts: ready or handed over only when every part is; otherwise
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

type Part = { partNo: number; sectionId: string | null; status: OrderStatus };
type Routed = { status: OrderStatus; workflow: Workflow; serveSectionId: string | null; parts: readonly Part[] };
/** One card on a screen: a whole order (`partNo` null), or one section's part of it. */
export type Card<O> = { order: O; partNo: number | null; status: OrderStatus };

/** Lines with no section are everybody's, so an order is never lost between screens. */
export const mine = (sectionId: string | null, section: string | null) => section === null || sectionId === null || sectionId === section;

/**
 * The kitchen display of a section (null: every section): its part of each order. With one status
 * for the whole order, "all sections" shows each order once.
 */
export function kitchenCards<O extends Routed>(orders: readonly O[], section: string | null): Card<O>[] {
  return orders.flatMap((o): Card<O>[] => {
    if (o.parts.length < 2 || (o.workflow === "single" && section === null)) return o.parts.some((p) => mine(p.sectionId, section)) ? [{ order: o, partNo: null, status: o.status }] : [];
    return o.parts.filter((p) => mine(p.sectionId, section) && p.status !== "served").map((p) => ({ order: o, partNo: p.partNo, status: o.workflow === "single" ? o.status : p.status }));
  });
}

/** The counter and runners of a section: whole orders it hands over, or its own parts when sections deliver separately. */
export function counterCards<O extends Routed>(orders: readonly O[], section: string | null): Card<O>[] {
  return orders.flatMap((o): Card<O>[] => {
    if (o.workflow === "separate" && o.parts.length > 1) {
      return o.parts.filter((p) => mine(p.sectionId, section) && p.status !== "served").map((p) => ({ order: o, partNo: p.partNo, status: p.status }));
    }
    const handsOver = o.workflow === "separate" ? (o.parts[0]?.sectionId ?? null) : o.serveSectionId;
    return mine(handsOver, section) ? [{ order: o, partNo: null, status: o.status }] : [];
  });
}
