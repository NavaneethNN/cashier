import { vistaKey } from "./vista-products";
import { MILLI, type StockRow } from "./vista-sheet";

/**
 * The admin's Stock Closing table (Admin → Stock Closing): one sheet per period
 * (morning, evening, full day) and location (Gold, Lobby + Lounge, Kitchen), plus the
 * overall sheet adding them. Physical Closing comes from the staff counts, and Receipt and
 * Rejection (staff) from the staff's entries; the admin can change all three on the
 * table. The changes are kept apart (closing_sheets), so the staff's own counts and
 * entries are never rewritten. Each row is coloured by its variance
 * (Physical − Vista Closing): red for a shortage, white when it balances, green for an excess.
 *
 * Pure (client-safe), so it is unit-tested; sums are exact in thousandths.
 */

/**
 * The admin's changes, by adjustmentKey: vistaKey(product) for Physical Closing,
 * "receipt:" / "rejection:" + vistaKey(product) for the staff Receipt and Rejection
 * (null: left blank).
 */
export type Adjustments = Record<string, number | null>;

/** The columns the admin can change: Physical Closing and the staff's Receipt and Rejection. */
export const ADJUST_FIELDS = ["physical", "receipt", "rejection"] as const;
export type AdjustField = (typeof ADJUST_FIELDS)[number];
export const isAdjustField = (v: unknown): v is AdjustField => ADJUST_FIELDS.includes(v as AdjustField);

/** Where a change to a product's figure is kept in Adjustments. */
export const adjustmentKey = (field: AdjustField, name: string): string =>
  field === "physical" ? vistaKey(name) : `${field}:${vistaKey(name)}`;

export type ClosingRow = StockRow & {
  /** The staff's physical closing (sections added), before any adjustment. */
  staff: number | null;
  /** The admin changed Physical Closing for this product. */
  adjusted: boolean;
  /**
   * The staff's Receipt and Rejection for the period as shown (null: blank), checked
   * against Vista's Received and Wastage: what the staff entered unless the admin changed it.
   */
  staffReceipt: number | null;
  staffRejection: number | null;
  /** The staff's Receipt and Rejection as they entered them (null when none entered). */
  enteredReceipt: number | null;
  enteredRejection: number | null;
  /** The admin changed the staff Receipt / Rejection for this product. */
  receiptAdjusted: boolean;
  rejectionAdjusted: boolean;
};

/** A row's figure in a column the admin can change: as shown, as the staff left it, and whether the admin changed it. */
export function rowField(row: ClosingRow, field: AdjustField): { value: number | null; staff: number | null; adjusted: boolean } {
  switch (field) {
    case "physical":
      return { value: row.physical, staff: row.staff, adjusted: row.adjusted };
    case "receipt":
      return { value: row.staffReceipt, staff: row.enteredReceipt, adjusted: row.receiptAdjusted };
    case "rejection":
      return { value: row.staffRejection, staff: row.enteredRejection, adjusted: row.rejectionAdjusted };
  }
}

/** The admin changed any of the row's figures (Physical Closing, Receipt or Rejection). */
export const changedByAdmin = (row: Pick<ClosingRow, "adjusted" | "receiptAdjusted" | "rejectionAdjusted">) =>
  row.adjusted || row.receiptAdjusted || row.rejectionAdjusted;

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
 * The sheet's rows with the admin's adjustments applied: Physical Closing replaced and
 * Variance recalculated; the staff Receipt and Rejection replaced. `ready`: every section of the sheet has submitted (a product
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
    const receiptKey = adjustmentKey("receipt", row.name);
    const rejectionKey = adjustmentKey("rejection", row.name);
    const receiptAdjusted = Object.hasOwn(adjustments, receiptKey);
    const rejectionAdjusted = Object.hasOwn(adjustments, rejectionKey);
    const enteredReceipt = mine?.receipt ?? null;
    const enteredRejection = mine?.rejection ?? null;
    return {
      ...row,
      staff: row.physical,
      adjusted,
      staffReceipt: receiptAdjusted ? adjustments[receiptKey] : enteredReceipt,
      staffRejection: rejectionAdjusted ? adjustments[rejectionKey] : enteredRejection,
      enteredReceipt,
      enteredRejection,
      receiptAdjusted,
      rejectionAdjusted,
      physical,
      variance: variance(physical, row),
      notCounted: ready && physical === null && (row.vistaClosing ?? 0) !== 0,
    };
  });
}

/**
 * The staff Receipt and Rejection as the sheet shows them (the admin's changes
 * included), for checking against Vista's Received and Wastage.
 */
export function shownStaffFigures(rows: ClosingRow[]): StaffFigures {
  return new Map(
    rows
      .filter((r) => r.staffReceipt !== null || r.staffRejection !== null)
      .map((r) => [vistaKey(r.name), { receipt: r.staffReceipt, rejection: r.staffRejection }]),
  );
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
      enteredReceipt: sum(all.map((r) => r.enteredReceipt)),
      enteredRejection: sum(all.map((r) => r.enteredRejection)),
      receiptAdjusted: all.some((r) => r.receiptAdjusted),
      rejectionAdjusted: all.some((r) => r.rejectionAdjusted),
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
  /** Products with any figure changed by the admin. */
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
    if (changedByAdmin(row)) s.adjusted++;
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
  /** Kitchen sheet: the products whose figures it took from the Lobby report. */
  fromLobby?: string[];
};

const isNum = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));
/** A figure added after a snapshot may have been kept: missing or malformed reads as blank. */
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A stored snapshot, or null when it is missing or malformed. */
export function readSnapshot(value: unknown, products: number | readonly string[]): ClosingSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<ClosingSnapshot>;
  const productCount = typeof products === "number" ? products : products.length;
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
  // Given the product list, the rows are put in its order (by product), so a snapshot taken before the
  // list was reordered still lines up with the other sheets; one that names other products cannot be read.
  let rows = v.rows;
  if (typeof products !== "number") {
    const byKey = new Map(rows.map((r) => [vistaKey(r.name), r]));
    const ordered = products.map((name) => byKey.get(vistaKey(name)));
    if (byKey.size !== rows.length || ordered.some((r) => !r)) return null;
    rows = ordered as typeof rows;
  }
  return {
    rows: rows.map((r) => ({
      ...r,
      receipt: num(r.receipt),
      transfers: num(r.transfers),
      adjustments: num(r.adjustments),
      staffReceipt: num(r.staffReceipt),
      staffRejection: num(r.staffRejection),
      // Snapshots from before Receipt and Rejection could be changed show them as entered.
      enteredReceipt: num(r.enteredReceipt === undefined ? r.staffReceipt : r.enteredReceipt),
      enteredRejection: num(r.enteredRejection === undefined ? r.staffRejection : r.enteredRejection),
      receiptAdjusted: r.receiptAdjusted === true,
      rejectionAdjusted: r.rejectionAdjusted === true,
      flags: strings(r.flags),
      adjusted: r.adjusted === true,
      inReport: r.inReport === true,
    })),
    staffNames: strings(v.staffNames),
    counted: strings(v.counted),
    fromLobby: strings(v.fromLobby),
  };
}
