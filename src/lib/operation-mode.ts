import type { CountShift } from "./count-shift";
import type { VistaPeriod } from "./vista-period";

/**
 * How stock moves between the two shifts (Admin → Settings → Stock operation):
 *  - "shift" (Operation 1, shift-wise): one stock all day. The Morning shift's closing is
 *    the Evening shift's opening, and the Evening closing is the next Morning's opening.
 *    The Evening sheet's previous shift difference is the Morning's.
 *  - "day" (Operation 2, day-wise): the Morning and Evening shifts are given separate
 *    stock. Each has its own opening: the Morning closing is the next day's Morning
 *    opening (never the Evening's), and the Evening closing the next day's Evening opening.
 *    Each sheet's previous shift difference is the same shift's on the day before.
 * Pure (client-safe) and unit-tested.
 */
export type OperationMode = "shift" | "day";

export const OPERATION_MODE_KEY = "stock_operation_mode";
export const DEFAULT_OPERATION_MODE: OperationMode = "shift";

export const isOperationMode = (v: unknown): v is OperationMode => v === "shift" || v === "day";

export const OPERATION_MODE_LABEL: Record<OperationMode, string> = {
  shift: "Operation 1: shift-wise",
  day: "Operation 2: day-wise",
};

export const OPERATION_MODE_HINT: Record<OperationMode, string> = {
  shift: "One stock all day. Morning closing becomes the Evening opening.",
  day: "Separate stock for each shift. Morning closing becomes the next day's Morning opening.",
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
      .filter((c): c is ModeChange => !!c && isOperationMode((c as ModeChange).mode) && typeof (c as ModeChange).from === "string" && /^\d{4}-\d{2}-\d{2}$/.test((c as ModeChange).from))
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
