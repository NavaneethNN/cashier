import { SHIFT_LABEL, type CountShift } from "./count-shift";
import { vistaKey } from "./vista-products";
import { MILLI, type VistaEntry } from "./vista-sheet";

/**
 * The physical opening of each section and shift: what the store person (or the admin)
 * entered for it, or else, carried forward, the closing count of the shift it follows
 * (see operation-mode.ts openingSource). A section's sheet (Gold, Lobby + Lounge, Kitchen)
 * adds its sections' openings; Physical variance compares the physical closing with it.
 * Pure (client-safe) and unit-tested; sums are exact in thousandths.
 */

/** The figures of one section and shift, by product id. */
export type OpeningFigures = Record<string, number>;

/** Where a section's opening for a shift comes from. */
export type OpeningSet = {
  kind: "entered" | "carried";
  /** Product id → quantity. */
  figures: Map<string, number>;
  /** Who entered it and when (entered), or whose closing it was (carried). */
  by: string | null;
  at: Date | null;
};

const toMilli = (n: number) => Math.round(n * MILLI);
const exact = (milli: number) => (milli === 0 ? 0 : milli / MILLI);

/** A figure as the opening form holds it: plain digits, no thousands separators (1200, not 1,200), so it saves as shown. */
export const openingText = (n: number | undefined) => (n === undefined ? "" : String(n));

/** A stored figures object, keeping only well-formed entries (product id → quantity ≥ 0). */
export function readOpeningFigures(value: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [id, v] of Object.entries(value as Record<string, unknown>))
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) out.set(id, exact(toMilli(v)));
  return out;
}

/** The closing counts of a submitted entry, as an opening carried forward (null while not submitted). */
export function carriedFrom(entry: Pick<VistaEntry, "status" | "items" | "closingStaffName"> | null | undefined): Map<string, number> | null {
  if (!entry || entry.status !== "COMPLETED") return null;
  const out = new Map<string, number>();
  for (const item of entry.items) if (item.closing !== null) out.set(item.productId, exact(toMilli(item.closing)));
  return out;
}

/** A section's opening for a shift: the saved one, else the carried one, else none. */
export function sectionOpening(
  saved: { figures: Map<string, number>; by: string | null; at: Date | null } | null,
  carried: { figures: Map<string, number> | null; by: string | null; at: Date | null } | null,
): OpeningSet | null {
  if (saved) return { kind: "entered", ...saved };
  if (carried?.figures) return { kind: "carried", figures: carried.figures, by: carried.by, at: carried.at };
  return null;
}

export type SheetOpening = {
  /** vistaKey → physical opening; null when any section and shift of the sheet has no opening. */
  figures: Map<string, number> | null;
  /** "Lounge Evening shift" and so on: openings neither entered nor carried forward. */
  missing: string[];
  /** One line per section and shift that has an opening. */
  parts: { section: string; shift: CountShift; kind: OpeningSet["kind"]; by: string | null; at: Date | null }[];
};

/**
 * A sheet's physical opening: its sections' openings for the given shifts, added by product
 * (vistaKey of the product's current name). A product none of them has stays out (blank).
 * When any section and shift has no opening at all, the sheet's opening is blank (null), so
 * Physical variance never shows a shortage that is only a missing opening.
 */
export function sheetOpening(opts: {
  sections: { id: string; name: string }[];
  shifts: CountShift[];
  /** `${sectionId}:${shift}` → that section's opening for the shift, or null. */
  sets: Map<string, OpeningSet | null>;
  /** Product id → current name (products on the Stock Closing Sheet). */
  productNames: Map<string, string>;
  /**
   * The products (vistaKey) each section holds. A product a section holds but left blank
   * in its opening is not counted, so the sheet's opening of that product is blank, not
   * the other sections' figure alone.
   */
  holds?: Map<string, Set<string>>;
}): SheetOpening {
  const missing: string[] = [];
  const parts: SheetOpening["parts"] = [];
  const totals = new Map<string, number>();
  const unknown = new Set<string>();
  for (const shift of opts.shifts) {
    for (const section of opts.sections) {
      const set = opts.sets.get(`${section.id}:${shift}`) ?? null;
      const label = opts.shifts.length > 1 ? `${section.name} ${SHIFT_LABEL[shift]}` : section.name;
      if (!set) {
        missing.push(label);
        continue;
      }
      parts.push({ section: section.name, shift, kind: set.kind, by: set.by, at: set.at });
      const has = new Set<string>();
      for (const [id, qty] of set.figures) {
        const name = opts.productNames.get(id);
        if (name === undefined) continue;
        const key = vistaKey(name);
        has.add(key);
        totals.set(key, (totals.get(key) ?? 0) + toMilli(qty));
      }
      for (const key of opts.holds?.get(section.id) ?? []) if (!has.has(key)) unknown.add(key);
    }
  }
  return {
    figures: missing.length > 0 ? null : new Map([...totals].filter(([k]) => !unknown.has(k)).map(([k, v]) => [k, exact(v)])),
    missing,
    parts,
  };
}

/**
 * Physical variance = Physical closing − (Physical opening + Received − Sales − Wastage):
 * what the shelf holds against what it should hold, from the physical opening and Vista's
 * movements. Blank without a physical closing or a physical opening, and unless the sheet
 * can be compared (`vistaIn`: its Vista report is in and every section has submitted its
 * closing); a blank Received, Sales or Wastage counts as 0, as on the sheet.
 */
export function physicalVarianceOf(r: {
  physical: number | null;
  physicalOpening: number | null;
  received: number | null;
  sales: number | null;
  wastage: number | null;
  vistaIn: boolean;
}): number | null {
  if (r.physical === null || r.physicalOpening === null || !r.vistaIn) return null;
  const m = (n: number | null) => (n === null ? 0 : toMilli(n));
  return exact(m(r.physical) - (m(r.physicalOpening) + m(r.received) - m(r.sales) - m(r.wastage)));
}

/**
 * One entry per section from several shifts' entries of a day (day-wise full day: the
 * Morning and Evening stocks added). A section's closing is submitted only once every one
 * of `shifts` has submitted (a shift not started yet keeps it waiting); product closings
 * are added (blank only when no shift counted the product); closed once all are closed;
 * staff names joined.
 */
export function mergeShiftEntries<E extends VistaEntry & { shift: string }>(entries: E[], shifts: readonly string[]): VistaEntry[] {
  const bySection = new Map<string, E[]>();
  for (const e of entries) if (shifts.includes(e.shift)) bySection.set(e.sectionId, [...(bySection.get(e.sectionId) ?? []), e]);
  return [...bySection].map(([sectionId, list]) => {
    const complete = shifts.every((s) => list.some((e) => e.shift === s && e.status === "COMPLETED"));
    const items = new Map<string, { productId: string; productName: string; closing: number | null }>();
    for (const e of list)
      for (const item of e.items) {
        const acc = items.get(item.productId) ?? { productId: item.productId, productName: item.productName, closing: null };
        if (item.closing !== null) acc.closing = exact(toMilli(acc.closing ?? 0) + toMilli(item.closing));
        items.set(item.productId, acc);
      }
    const names = [...new Set(list.map((e) => e.closingStaffName?.trim()).filter((n): n is string => Boolean(n)))];
    return {
      sectionId,
      status: complete ? "COMPLETED" : "PENDING",
      closingStaffName: names.length ? names.join(", ") : null,
      closedAt: complete && list.every((e) => e.closedAt) ? list.map((e) => e.closedAt!).sort((a, b) => b.getTime() - a.getTime())[0] : null,
      items: [...items.values()],
    };
  });
}
