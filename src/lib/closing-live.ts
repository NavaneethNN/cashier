import { previousPeriod } from "@/lib/operation-mode";
import type { VistaPeriod } from "@/lib/vista-period";

/**
 * The sheets (date and period) a period's Stock Closing page reads: its own and the previous
 * shift's, whose differences show in Prev. shift difference, both shift-wise and day-wise
 * (whichever the date's operation uses; Operation 2 with common and separate products uses both).
 */
export function liveSheets(date: string, period: VistaPeriod): { date: string; period: VistaPeriod }[] {
  const all = [{ date, period }, previousPeriod("shift", date, period), previousPeriod("day", date, period)];
  return all.filter((s, i) => all.findIndex((t) => t.date === s.date && t.period === s.period) === i);
}

/**
 * The figures of a sheet row that change from outside the sheet: the staff's physical closing
 * (sections added), their Receipt and Rejection as entered, and the physical opening.
 */
export type LiveField = "physical" | "receipt" | "rejection" | "opening";

type LiveRow = {
  name: string;
  staff: number | null;
  enteredReceipt: number | null;
  enteredRejection: number | null;
  physicalOpening: number | null;
};

const milli = (n: number | null | undefined) => (n === null || n === undefined ? null : Math.round(n * 1000));

/**
 * What changed from outside the sheet between two versions of it, by product. The sheet's own
 * changes (Physical closing, Receipt or Rejection changed on the table, a note) are not among
 * them: they leave the staff's figures as they were.
 */
export function liveChanges(before: readonly LiveRow[], after: readonly LiveRow[]): Map<string, LiveField[]> {
  const old = new Map(before.map((r) => [r.name, r]));
  const out = new Map<string, LiveField[]>();
  for (const row of after) {
    const was = old.get(row.name);
    if (!was) continue;
    const fields: LiveField[] = [];
    if (milli(was.staff) !== milli(row.staff)) fields.push("physical");
    if (milli(was.enteredReceipt) !== milli(row.enteredReceipt)) fields.push("receipt");
    if (milli(was.enteredRejection) !== milli(row.enteredRejection)) fields.push("rejection");
    if (milli(was.physicalOpening) !== milli(row.physicalOpening)) fields.push("opening");
    if (fields.length > 0) out.set(row.name, fields);
  }
  return out;
}

/** How long a changed figure stays highlighted. */
export const FLASH_MS = 3_000;

/** Highlighted cells: `${product}|${field}` → the number of the change (a new one restarts the highlight). */
export type Flash = { n: number; cells: ReadonlyMap<string, number> };

export const flashKey = (name: string, field: LiveField) => `${name}|${field}`;

/** Adds a change's figures to the highlighted cells. */
export function addFlash(flash: Flash | null, changes: ReadonlyMap<string, readonly LiveField[]>): Flash {
  const n = (flash?.n ?? 0) + 1;
  const cells = new Map(flash?.cells);
  for (const [name, fields] of changes) for (const field of fields) cells.set(flashKey(name, field), n);
  return { n, cells };
}
