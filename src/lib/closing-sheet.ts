import { vistaKey } from "./vista-products";
import { MILLI, type StockRow } from "./vista-sheet";

/**
 * The admin's Stock Closing table (Admin → Stock Closing): one sheet per period
 * (morning, evening, full day) and location (Gold, Lobby + Lounge), plus the overall
 * sheet adding both. Physical Closing comes from the staff counts and can be adjusted
 * by the admin on the table; the adjustments are kept apart (closing_sheets), so the
 * staff counts are never rewritten. Each row is coloured by its variance
 * (Physical − Vista Closing): red for a shortage, white when it balances, green for an excess.
 *
 * Pure (client-safe), so it is unit-tested; sums are exact in thousandths.
 */

/** vistaKey(product) → the admin's Physical Closing (null: left blank). */
export type Adjustments = Record<string, number | null>;

export type ClosingRow = StockRow & {
  /** The staff's physical closing (sections added), before any adjustment. */
  staff: number | null;
  /** The admin changed Physical Closing for this product. */
  adjusted: boolean;
  /** The staff's Receipt and Rejection for the period (null when none entered), checked against Vista's Received and Wastage. */
  staffReceipt: number | null;
  staffRejection: number | null;
};

/** The staff's Receipt & Rejection totals, by vistaKey. */
export type StaffFigures = Map<string, { receipt: number | null; rejection: number | null }>;

export type Tone = "short" | "even" | "excess" | "none";

const toMilli = (n: number) => Math.round(n * MILLI);
const fromMilli = (n: number) => n / MILLI;

/** A stored adjustments object, keeping only well-formed entries. */
export function readAdjustments(value: unknown): Adjustments {
  const out: Adjustments = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === null) out[key] = null;
    else if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[key] = fromMilli(toMilli(v));
  }
  return out;
}

function variance(physical: number | null, row: Pick<StockRow, "inReport" | "vistaClosing">): number | null {
  if (physical === null || !row.inReport || row.vistaClosing === null) return null;
  return fromMilli(toMilli(physical) - toMilli(row.vistaClosing));
}

/**
 * The sheet's rows with the admin's adjustments applied: Physical Closing replaced,
 * Variance recalculated. `ready`: every section of the sheet has submitted (a product
 * nobody counted while Vista has stock is then flagged as not counted).
 */
export function applyAdjustments(
  rows: StockRow[],
  adjustments: Adjustments,
  ready: boolean,
  staff: StaffFigures = new Map(),
): ClosingRow[] {
  return rows.map((row) => {
    const key = vistaKey(row.name);
    const mine = staff.get(key);
    const adjusted = Object.hasOwn(adjustments, key);
    const physical = adjusted ? adjustments[key] : row.physical;
    return {
      ...row,
      staff: row.physical,
      adjusted,
      staffReceipt: mine?.receipt ?? null,
      staffRejection: mine?.rejection ?? null,
      physical,
      variance: variance(physical, row),
      notCounted: ready && physical === null && (row.vistaClosing ?? 0) !== 0,
    };
  });
}

const sum = (values: (number | null)[]): number | null =>
  values.some((v) => v !== null) ? fromMilli(values.reduce<number>((a, v) => a + (v === null ? 0 : toMilli(v)), 0)) : null;

/**
 * The overall sheet: the locations' rows added product by product. Physical Closing
 * is the sum of the locations' (adjusted) physical closing; the Vista figures are added
 * only when every location has its report (`withVista`), else left blank.
 */
export function combineLocations(locations: ClosingRow[][], opts: { withVista: boolean; ready: boolean }): ClosingRow[] {
  const [first] = locations;
  if (!first) return [];
  return first.map((row, i) => {
    const all = locations.map((rows) => rows[i]);
    if (all.some((r) => !r || vistaKey(r.name) !== vistaKey(row.name))) throw new Error(`Row ${i + 1} does not match across locations`);
    const inReport = opts.withVista && all.some((r) => r.inReport);
    const field = (f: "opening" | "received" | "receipt" | "transfers" | "adjustments" | "sales" | "wastage" | "vistaClosing") =>
      inReport ? sum(all.map((r) => (r.inReport ? r[f] : null))) : null;
    const physical = sum(all.map((r) => r.physical));
    const vistaClosing = field("vistaClosing");
    const out: ClosingRow = {
      slNo: row.slNo,
      group: row.group,
      name: row.name,
      inReport,
      opening: field("opening"),
      received: field("received"),
      receipt: field("receipt"),
      transfers: field("transfers"),
      adjustments: field("adjustments"),
      sales: field("sales"),
      wastage: field("wastage"),
      vistaClosing,
      physical,
      staff: sum(all.map((r) => r.staff)),
      adjusted: all.some((r) => r.adjusted),
      staffReceipt: sum(all.map((r) => r.staffReceipt)),
      staffRejection: sum(all.map((r) => r.staffRejection)),
      variance: null,
      remark: opts.withVista && !inReport ? "Not in Vista report" : null,
      notCounted: false,
      flags: inReport ? all.flatMap((r) => r.flags) : [],
    };
    out.variance = variance(physical, out);
    out.notCounted = opts.ready && physical === null && (vistaClosing ?? 0) !== 0;
    return out;
  });
}

/** Red for a shortage, white when it balances, green for an excess; none without both figures. */
export function toneOf(row: Pick<ClosingRow, "variance">): Tone {
  if (row.variance === null) return "none";
  return row.variance < 0 ? "short" : row.variance > 0 ? "excess" : "even";
}

export type ClosingSummary = {
  short: number;
  even: number;
  excess: number;
  /** Products without both a physical closing and a Vista closing. */
  open: number;
  adjusted: number;
  notCounted: number;
  /** Sum of the shortages (positive) and of the excesses, across products. */
  shortQty: number;
  excessQty: number;
};

export function summarize(rows: ClosingRow[]): ClosingSummary {
  const s: ClosingSummary = { short: 0, even: 0, excess: 0, open: 0, adjusted: 0, notCounted: 0, shortQty: 0, excessQty: 0 };
  let shortMilli = 0;
  let excessMilli = 0;
  for (const row of rows) {
    const tone = toneOf(row);
    if (tone === "none") s.open++;
    else s[tone]++;
    if (tone === "short") shortMilli -= toMilli(row.variance!);
    if (tone === "excess") excessMilli += toMilli(row.variance!);
    if (row.adjusted) s.adjusted++;
    if (row.notCounted) s.notCounted++;
  }
  s.shortQty = fromMilli(shortMilli);
  s.excessQty = fromMilli(excessMilli);
  return s;
}

/** What a locked sheet keeps: exactly what was shown and downloaded when it was locked. */
export type ClosingSnapshot = {
  rows: ClosingRow[];
  staffNames: string[];
  /** Sections counted into the sheet. */
  counted: string[];
};

const isNum = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));
/** A figure added after a snapshot may have been kept: missing or malformed reads as blank. */
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A stored snapshot, or null when it is missing or malformed. */
export function readSnapshot(value: unknown, productCount: number): ClosingSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<ClosingSnapshot>;
  if (!Array.isArray(v.rows) || v.rows.length !== productCount) return null;
  const ok = v.rows.every(
    (r) =>
      r &&
      typeof r.name === "string" &&
      typeof r.slNo === "number" &&
      (["opening", "received", "sales", "wastage", "vistaClosing", "physical", "staff", "variance"] as const).every((f) => isNum(r[f])),
  );
  if (!ok) return null;
  const strings = (a: unknown) => (Array.isArray(a) ? a.filter((s): s is string => typeof s === "string") : []);
  return {
    rows: v.rows.map((r) => ({
      ...r,
      receipt: num(r.receipt),
      transfers: num(r.transfers),
      adjustments: num(r.adjustments),
      staffReceipt: num(r.staffReceipt),
      staffRejection: num(r.staffRejection),
      flags: strings(r.flags),
      adjusted: r.adjusted === true,
      inReport: r.inReport === true,
    })),
    staffNames: strings(v.staffNames),
    counted: strings(v.counted),
  };
}
