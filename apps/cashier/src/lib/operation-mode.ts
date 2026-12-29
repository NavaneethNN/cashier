import type { CountShift } from "./count-shift";
import type { VistaPeriod } from "./vista-period";
import { VISTA_PRODUCTS, vistaKey } from "./vista-products";

/**
 * How stock moves between the two shifts (Admin → Settings → Stock operation):
 *  - "shift" (Operation 1, shift-wise): one stock all day. The Morning shift's closing is
 *    the Evening shift's opening, and the Evening closing is the next Morning's opening.
 *    The Evening sheet's previous shift difference is the Morning's.
 *  - "day" (Operation 2, day-wise): the Morning and Evening shifts are given separate
 *    stock. Each has its own opening: the Morning closing is the next day's Morning
 *    opening (never the Evening's), and the Evening closing the next day's Evening opening.
 *    Each sheet's previous shift difference is the same shift's on the day before.
 *    Products marked common to both shifts still move shift-wise (see StockPlan below).
 * Pure (client-safe) and unit-tested.
 */
export type OperationMode = "shift" | "day";

export const OPERATION_MODE_KEY = "stock_operation_mode";
const DEFAULT_OPERATION_MODE: OperationMode = "shift";

export const isOperationMode = (v: unknown): v is OperationMode => v === "shift" || v === "day";

export const OPERATION_MODE_LABEL: Record<OperationMode, string> = {
  shift: "Operation 1: shift-wise",
  day: "Operation 2: day-wise",
};

export const OPERATION_MODE_HINT: Record<OperationMode, string> = {
  shift: "One stock all day. Morning closing becomes the Evening opening.",
  day: "Common products: Morning closing becomes the Evening opening. Products separate per shift: Morning closing becomes the next day's Morning opening.",
};

/** One change of the setting: the mode used from this business date on. */
export type ModeChange = { mode: OperationMode; from: string };

/**
 * The mode of a business date: the latest change from on or before it (shift-wise before
 * any change). So switching the mode changes today and later dates only; earlier sheets,
 * their carried openings and their Prev. shift difference stay as they were.
 */
export function modeOn(history: readonly ModeChange[], date: string): OperationMode {
  let mode: OperationMode = DEFAULT_OPERATION_MODE;
  let at = "";
  for (const c of history)
    if (c.from <= date && c.from >= at) {
      mode = c.mode;
      at = c.from;
    }
  return mode;
}

/** The history with a switch to `mode` from `from` on (changes from that date on are replaced). */
export function withModeChange(history: readonly ModeChange[], mode: OperationMode, from: string): ModeChange[] {
  return [...history.filter((c) => c.from < from), { mode, from }].sort((a, b) => a.from.localeCompare(b.from));
}

/** A stored history, keeping only well-formed entries (an older value holding just `mode` applies to every date). */
export function readModeHistory(value: unknown): ModeChange[] {
  const v = (value ?? {}) as { mode?: unknown; history?: unknown };
  if (Array.isArray(v.history))
    return v.history
      .filter(
        (c): c is ModeChange =>
          !!c && isOperationMode((c as ModeChange).mode) && typeof (c as ModeChange).from === "string" && /^\d{4}-\d{2}-\d{2}$/.test((c as ModeChange).from),
      )
      .sort((a, b) => a.from.localeCompare(b.from));
  return isOperationMode(v.mode) ? [{ mode: v.mode, from: "0001-01-01" }] : [];
}

const dayBefore = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

/**
 * The shift whose differences show in a sheet's Prev. shift difference column (and whose
 * Vista closing is this period's Vista opening in shift-wise mode).
 *  - shift-wise: the evening's previous is this morning; a morning's (and a full day's) is
 *    yesterday's evening;
 *  - day-wise: the same period on the day before (morning ← yesterday's morning,
 *    evening ← yesterday's evening, full day ← yesterday's full day).
 */
export function previousPeriod(mode: OperationMode, date: string, period: VistaPeriod): { date: string; period: VistaPeriod } {
  if (mode === "day") return { date: dayBefore(date), period };
  if (period === "evening") return { date, period: "morning" };
  return { date: dayBefore(date), period: "evening" };
}

/**
 * Where a shift's physical opening is carried forward from (prefilled, and used while the
 * store has not entered it): the closing count of this shift.
 *  - shift-wise: Morning ← yesterday's Evening closing; Evening ← this Morning's closing;
 *  - day-wise: Morning ← yesterday's Morning closing; Evening ← yesterday's Evening closing.
 */
export function openingSource(mode: OperationMode, date: string, shift: CountShift): { date: string; shift: CountShift } {
  if (mode === "day") return { date: dayBefore(date), shift };
  return shift === "EVENING" ? { date, shift: "MORNING" } : { date: dayBefore(date), shift: "EVENING" };
}

/**
 * The shifts whose physical openings make up a period's physical opening: the Morning's
 * for the morning, the Evening's for the evening; for the full day, the Morning's
 * (shift-wise: the day starts once) or both (day-wise: two stocks).
 */
export function openingShifts(mode: OperationMode, period: VistaPeriod): CountShift[] {
  if (period === "morning") return ["MORNING"];
  if (period === "evening") return ["EVENING"];
  return mode === "day" ? ["MORNING", "EVENING"] : ["MORNING"];
}

/**
 * The shifts whose closing counts make up a period's physical closing: the period's own
 * shift; for the full day, the Evening's (shift-wise: it carries on with the morning's
 * stock) or both (day-wise: two stocks).
 */
export function closingShifts(mode: OperationMode, period: VistaPeriod): CountShift[] {
  if (period === "morning") return ["MORNING"];
  if (period === "evening") return ["EVENING"];
  return mode === "day" ? ["MORNING", "EVENING"] : ["EVENING"];
}

/** The periods whose sheets use a shift's physical opening (an opening is fixed once any of them is locked). */
export function periodsUsingOpening(mode: OperationMode, shift: CountShift): VistaPeriod[] {
  return (["morning", "evening", "day"] as const).filter((p) => openingShifts(mode, p).includes(shift));
}

/*
 * Operation 2's product split (Physical opening → Shift products): each Stock Closing
 * product is either common to both shifts (it moves as in Operation 1: the Morning closing
 * is the Evening opening) or separate per shift (it moves day-wise). Products not marked
 * common are separate, so Operation 2 with nothing marked is fully day-wise. Operation 1
 * treats every product as common. A change applies from its business date on, like the
 * operation itself.
 */

export const SHIFT_PRODUCTS_KEY = "stock_shift_products";

/** The paper sheets' products, by vistaKey (the default; the Stock Closing products are the catalog's, src/lib/catalog.ts). */
export const SHEET_PRODUCT_KEYS: readonly string[] = VISTA_PRODUCTS.map(vistaKey);

/** One change of the split: the products (vistaKey) common to both shifts from this business date on. */
export type CommonChange = { common: string[]; from: string };

/** The products common to both shifts on a date: the latest change from on or before it (none before any change). */
export function commonOn(history: readonly CommonChange[], date: string): Set<string> {
  let common: string[] = [];
  let at = "";
  for (const c of history)
    if (c.from <= date && c.from >= at) {
      common = c.common;
      at = c.from;
    }
  return new Set(common);
}

/** The history with the split set to `common` from `from` on (changes from that date on are replaced). */
export function withCommonChange(history: readonly CommonChange[], common: readonly string[], from: string): CommonChange[] {
  return [...history.filter((c) => c.from < from), { common: [...new Set(common)].sort(), from }].sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * A stored history, keeping only well-formed entries and the `known` products (by default the
 * paper sheets' products; null keeps every product, as a product may get its category back).
 */
export function readCommonHistory(value: unknown, knownKeys: readonly string[] | null = SHEET_PRODUCT_KEYS): CommonChange[] {
  const v = (value ?? {}) as { history?: unknown };
  if (!Array.isArray(v.history)) return [];
  const known = knownKeys ? new Set(knownKeys) : null;
  return v.history
    .filter(
      (c): c is CommonChange =>
        !!c &&
        Array.isArray((c as CommonChange).common) &&
        typeof (c as CommonChange).from === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test((c as CommonChange).from),
    )
    .map((c) => ({ from: c.from, common: c.common.filter((k): k is string => typeof k === "string" && (!known || known.has(k))) }))
    .sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * How stock moves on a business date: the operation and, for Operation 2, the products common to
 * both shifts. `keys`: the Stock Closing products (vistaKey; default: the paper sheets' products).
 */
export type StockPlan = { mode: OperationMode; common: ReadonlySet<string>; keys?: readonly string[] };

/** The Stock Closing products a plan works with (vistaKey). */
export const planKeys = (plan: StockPlan): readonly string[] => plan.keys ?? SHEET_PRODUCT_KEYS;

/** Operation 1 (every product moves shift-wise). */
export const SHIFT_WISE: StockPlan = { mode: "shift", common: new Set() };

/** How one product (vistaKey) moves: shift-wise in Operation 1 and when common, else day-wise. */
export const productMode = (plan: StockPlan, key: string): OperationMode => (plan.mode === "day" && !plan.common.has(key) ? "day" : "shift");

/** The ways products move under a plan (shift-wise first): one or both. */
export function planModes(plan: StockPlan): OperationMode[] {
  if (plan.mode === "shift") return ["shift"];
  const common = planKeys(plan).some((k) => plan.common.has(k));
  const separate = planKeys(plan).some((k) => !plan.common.has(k));
  return [...(common ? (["shift"] as const) : []), ...(separate ? (["day"] as const) : [])];
}

const unionShifts = (lists: CountShift[][]): CountShift[] => (["MORNING", "EVENING"] as const).filter((s) => lists.some((l) => l.includes(s)));

/** The shifts whose openings any product of a period's sheet uses (see openingShifts). */
export const planOpeningShifts = (plan: StockPlan, period: VistaPeriod): CountShift[] => unionShifts(planModes(plan).map((m) => openingShifts(m, period)));

/** The shifts whose closing counts any product of a period's sheet uses (see closingShifts). */
export const planClosingShifts = (plan: StockPlan, period: VistaPeriod): CountShift[] => unionShifts(planModes(plan).map((m) => closingShifts(m, period)));

/** The periods whose sheets use a shift's physical opening for some product. */
export function planPeriodsUsingOpening(plan: StockPlan, shift: CountShift): VistaPeriod[] {
  const modes = planModes(plan);
  return (["morning", "evening", "day"] as const).filter((p) => modes.some((m) => openingShifts(m, p).includes(shift)));
}

/**
 * The previous shifts whose differences show in a period's Prev. shift difference: one per
 * way products move (common products follow the shift-wise previous shift, separate ones
 * the same period the day before), each with the products it applies to.
 */
export function previousPeriods(plan: StockPlan, date: string, period: VistaPeriod): { mode: OperationMode; date: string; period: VistaPeriod }[] {
  return planModes(plan).map((mode) => ({ mode, ...previousPeriod(mode, date, period) }));
}

/**
 * A sheet's previous differences (by vistaKey) from the previous shifts of `previousPeriods`:
 * each product's from the previous shift of the way it moves (with one previous shift, all of it).
 */
export function previousDifferencesFor(plan: StockPlan, parts: { mode: OperationMode; differences: Map<string, number> }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const part of parts) for (const [k, v] of part.differences) if (parts.length === 1 || productMode(plan, k) === part.mode) out.set(k, v);
  return out;
}

/** A previous shift's sheet that Prev. shift difference comes from, and the products it is used for (null: all). */
export type PreviousSheet = { label: string; products: "common" | "separate" | null };

/**
 * Names the previous sheets: "the Evening 24-12-2026 Gold sheet", or with common and separate
 * products "the Morning 25-12-2026 Gold sheet (common products) and the Evening 24-12-2026
 * Gold sheet (separate products)". `title` null: the Overall ("the Evening 24-12-2026 sheets").
 */
export function previousSheetsText(parts: readonly PreviousSheet[], title: string | null): string {
  return parts.map((p) => `the ${p.label} ${title ? `${title} sheet` : "sheets"}${p.products ? ` (${p.products} products)` : ""}`).join(" and ");
}
