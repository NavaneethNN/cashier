import type { CatalogGroup } from "./catalog";
import { vistaKey } from "./vista-products";
import { formatQuantity, normalizeExpression, parseAdjustment, parseQuantity } from "@kg/core/quantity";
import { MILLI, type StockRow } from "./vista-sheet";
import { physicalVarianceOf } from "./physical-opening";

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
 * The admin's changes, by adjustmentKey (see below). A number replaces the figure, null
 * leaves it blank; the note (Remarks) is text.
 */
export type Adjustments = Record<string, number | string | null>;

/**
 * The columns the admin can change, in the table's order. Total (Opening + Received)
 * and Variance (Physical − Vista closing) are the sheet's formulas, so they are never
 * typed: they follow the figures they are made of.
 */
export const ADJUST_FIELDS = [
  "opening",
  "transfers",
  "adjustments",
  "receipt",
  "complimentary",
  "wastage",
  "rejection",
  "sales",
  "vistaClosing",
  "physical",
  "returnToStore",
  "note",
] as const;
export type AdjustField = (typeof ADJUST_FIELDS)[number];
export const isAdjustField = (v: unknown): v is AdjustField => ADJUST_FIELDS.includes(v as AdjustField);

/** The quantity columns (every field but the note). */
export type QuantityField = Exclude<AdjustField, "note">;

/**
 * Figures that may be below zero, as in Vista (an adjustment, a sales return, a stock
 * that ran negative). Counts and entries cannot.
 */
const NEGATIVE_FIELDS: readonly AdjustField[] = ["opening", "transfers", "adjustments", "sales", "vistaClosing"];

/** The longest note kept in Remarks. */
export const NOTE_MAX = 200;

/**
 * Where a change to a product's figure is kept in Adjustments: vistaKey(product) for
 * Physical Closing (as before), field + ":" + vistaKey(product) for the rest
 * ("receipt:" and "rejection:" are the staff's Receipt and Rejection).
 */
export const adjustmentKey = (field: AdjustField, name: string): string => (field === "physical" ? vistaKey(name) : `${field}:${vistaKey(name)}`);

/**
 * A typed figure for a column: blank (null), a quantity (sums and differences such as
 * 1+1 or 10-2.5 are worked out, exact to 3 decimals; below zero only where Vista allows
 * it), or the note's text. Used on the device and again on the server.
 */
export function readFigure(field: AdjustField, raw: string): { ok: true; value: number | string | null } | { ok: false; error: string } {
  if (field === "note") {
    const note = raw.trim().replace(/\s+/g, " ");
    if (note.length > NOTE_MAX) return { ok: false, error: `Keep the note under ${NOTE_MAX} characters` };
    return { ok: true, value: note === "" ? null : note };
  }
  // A leading "=" (as typed in Excel: =1+1) is allowed.
  const text = normalizeExpression(raw).replace(/^=/, "");
  if (text === "") return { ok: true, value: null };
  const parsed = NEGATIVE_FIELDS.includes(field) ? parseAdjustment(text) : parseQuantity(text);
  return parsed.ok ? { ok: true, value: parsed.value } : parsed;
}

/** The field a stored key belongs to (a key without a known prefix is Physical Closing). */
function fieldOfKey(key: string): AdjustField {
  const i = key.indexOf(":");
  const prefix = i < 0 ? "" : key.slice(0, i);
  return i >= 0 && isAdjustField(prefix) && prefix !== "physical" ? prefix : "physical";
}

/**
 * What a row is worked out from before the admin's changes: the Vista figures as
 * uploaded and the staff's counts and entries. Sent with an open sheet, so the table
 * recalculates a row on the device the moment a figure is changed, with the same
 * arithmetic as the server.
 */
export type RowSource = {
  slNo: number;
  group: string;
  name: string;
  inReport: boolean;
  /** Vista: Opening, the report's Receipt (B; in Received, not shown), Transfers, Adjustments, Sales, Wastage, Closing. */
  opening: number | null;
  receipt: number | null;
  transfers: number | null;
  adjustments: number | null;
  sales: number | null;
  wastage: number | null;
  vistaClosing: number | null;
  /** The staff's physical closing (sections added) and their Receipt and Rejection. */
  physical: number | null;
  staffReceipt: number | null;
  staffRejection: number | null;
  /** The sheet's physical opening (the store's, or carried forward; sections added), or null. */
  physicalOpening: number | null;
  /** The sheet's Vista report is in (Physical variance is blank without it). Missing: in. */
  vistaIn?: boolean;
  /** Every section of the sheet has submitted (a product nobody counted is then flagged). */
  ready: boolean;
  remark: string | null;
  flags: string[];
};

export type ClosingRow = StockRow & {
  /**
   * Physical − Vista closing, before the previous shift's difference is taken off.
   * `variance` is this, or this − prevShortage when the sheet's checkbox is on.
   */
  rawVariance: number | null;
  /**
   * The previous shift's difference of this product on the same sheet (its raw variance,
   * shortage below zero, excess above): carried into this shift's Vista opening. Null
   * when it had none. (Named prevShortage: locked sheets store it under this name.)
   */
  prevShortage: number | null;
  /** Total (H) = Opening + Received; blank when the row has none of the sheet's figures. */
  total: number | null;
  /** Complimentary (F) and Return to store (M): blank unless the admin fills them. */
  complimentary: number | null;
  returnToStore: number | null;
  /** The admin's note, written into Remarks (N) after the sheet's own remarks. */
  note: string | null;
  /** The staff's physical closing (sections added), before any adjustment. */
  staff: number | null;
  /** The physical opening (see physical-opening.ts), or null when not entered. */
  physicalOpening: number | null;
  /**
   * Physical closing − (Physical opening + Received − Sales − Wastage); null without a
   * physical opening, a physical closing or the Vista report.
   */
  physicalVariance: number | null;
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
  /** Every column the admin changed on this row. */
  changed: AdjustField[];
  /** What the row is worked out from (an open location sheet); null on a locked or overall sheet. */
  source: RowSource | null;
  /**
   * Overall sheet only: where its variance comes from, one entry per location that has
   * a figure for the product. The entries' variances add up to the overall variance.
   */
  parts?: VariancePart[];
};

/** One location's share of an overall variance (see combineLocations). */
export type VariancePart = {
  /** "Gold", "Lobby + Lounge" or "Kitchen". */
  location: string;
  physical: number | null;
  vistaClosing: number | null;
  /** The previous shift's difference taken off at this location (its box is ticked), else null. */
  prevShortage: number | null;
  /**
   * Physical − Vista closing − the shortage taken off, a blank figure counting as 0 as
   * it does in the overall sums. Equals the location's own variance once both are filled.
   */
  variance: number;
};

type FieldValue = number | string | null;

/** A row's figure in a column: as shown. */
function fieldValue(row: ClosingRow, field: AdjustField): FieldValue {
  switch (field) {
    case "receipt":
      return row.staffReceipt;
    case "rejection":
      return row.staffRejection;
    default:
      return row[field];
  }
}

/** A row's figure before the admin's changes: the staff's or Vista's (null for the blank columns). */
function originalValue(row: ClosingRow, field: AdjustField): FieldValue {
  const s = row.source;
  switch (field) {
    case "physical":
      return row.staff;
    case "receipt":
      return row.enteredReceipt;
    case "rejection":
      return row.enteredRejection;
    case "complimentary":
    case "returnToStore":
    case "note":
      return null;
    default:
      return s ? s[field] : fieldValue(row, field);
  }
}

/** The admin changed this column of the row. */
function isChanged(row: Pick<ClosingRow, "changed" | "adjusted" | "receiptAdjusted" | "rejectionAdjusted">, field: AdjustField): boolean {
  if (row.changed.includes(field)) return true;
  return field === "physical" ? row.adjusted : field === "receipt" ? row.receiptAdjusted : field === "rejection" ? row.rejectionAdjusted : false;
}

/** A row's figure in a column the admin can change: as shown, as it was before (the staff's or Vista's), and whether the admin changed it. */
export function rowField(row: ClosingRow, field: AdjustField): { value: FieldValue; original: FieldValue; adjusted: boolean } {
  const adjusted = isChanged(row, field);
  return {
    value: fieldValue(row, field),
    original: adjusted ? originalValue(row, field) : fieldValue(row, field),
    adjusted,
  };
}

/** The admin changed any of the row's figures. */
export const changedByAdmin = (row: Pick<ClosingRow, "changed" | "adjusted" | "receiptAdjusted" | "rejectionAdjusted">) =>
  row.changed.length > 0 || row.adjusted || row.receiptAdjusted || row.rejectionAdjusted;

/** The staff's Receipt & Rejection totals, by vistaKey. */
export type StaffFigures = Map<string, { receipt: number | null; rejection: number | null }>;

export type Tone = "short" | "even" | "excess" | "none";

const toMilli = (n: number) => Math.round(n * MILLI);
const fromMilli = (n: number) => n / MILLI;
/** Exact in thousandths; -0 reads as 0. */
const exact = (milli: number) => (milli === 0 ? 0 : fromMilli(milli));

/** A stored adjustments object, keeping only well-formed entries. */
export function readAdjustments(value: unknown): Adjustments {
  const out: Adjustments = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    const field = fieldOfKey(key);
    if (v === null) out[key] = null;
    else if (field === "note") {
      if (typeof v === "string" && v.trim()) out[key] = v.trim().slice(0, NOTE_MAX);
    } else if (typeof v === "number" && Number.isFinite(v) && (v >= 0 || NEGATIVE_FIELDS.includes(field))) out[key] = exact(toMilli(v));
  }
  return out;
}

/** Older uploads did not keep Received's split: Transfers then shows the whole Received. */
const hasSplit = (r: Pick<StockRow, "receipt" | "transfers" | "adjustments">) => r.receipt !== null || r.transfers !== null || r.adjustments !== null;

/** Nullable sum, exact in thousandths: blank only when every figure is blank. */
const sum = (values: (number | null)[]): number | null =>
  values.some((v) => v !== null) ? exact(values.reduce<number>((a, v) => a + (v === null ? 0 : toMilli(v)), 0)) : null;
const m = (n: number | null) => (n === null ? 0 : toMilli(n));

/** What a row is worked out from: the sheet's row (Vista and staff counts) and the staff's entries. */
export function rowSource(
  row: StockRow,
  ready: boolean,
  staff?: { receipt: number | null; rejection: number | null },
  opening: { physicalOpening: number | null; vistaIn: boolean } = { physicalOpening: null, vistaIn: true },
): RowSource {
  const split = hasSplit(row);
  const older = row.inReport && !split && row.received !== null && row.received !== 0;
  return {
    slNo: row.slNo,
    group: row.group,
    name: row.name,
    inReport: row.inReport,
    opening: row.opening,
    // Without the split, all of Received shows as Transfers.
    receipt: split ? row.receipt : null,
    transfers: split ? row.transfers : row.received,
    adjustments: split ? row.adjustments : null,
    sales: row.sales,
    wastage: row.wastage,
    vistaClosing: row.vistaClosing,
    physical: row.physical,
    staffReceipt: staff?.receipt ?? null,
    staffRejection: staff?.rejection ?? null,
    physicalOpening: opening.physicalOpening,
    vistaIn: opening.vistaIn,
    ready,
    remark: row.remark,
    flags: [
      ...row.flags,
      ...(split && row.receipt !== null && row.receipt !== 0 ? [`Vista Receipt ${fromMilli(toMilli(row.receipt))} is in Received and Total`] : []),
      ...(older ? ["Older Vista upload: Transfers shows all of Received"] : []),
    ],
  };
}

/** The sheet's Total (H = Opening + Received): blank when none of Opening, Received, Complimentary, Wastage and Sales is filled. */
function totalOf(r: Pick<ClosingRow, "opening" | "received" | "complimentary" | "wastage" | "sales">): number | null {
  if ([r.opening, r.received, r.complimentary, r.wastage, r.sales].every((v) => v === null)) return null;
  return exact(m(r.opening) + m(r.received));
}

const variance = (physical: number | null, closing: number | null) =>
  physical === null || closing === null ? null : exact(toMilli(physical) - toMilli(closing));

/**
 * One row as the sheet shows it, with the admin's changes. Every column follows the
 * figures it is made of, exact in thousandths:
 *
 *   Received      = Vista Receipt + Transfers + Adjustments
 *   Total         = Opening + Received                      (the sheet's H)
 *   Vista closing = Vista's closing, moved by every change to Opening, Received, Sales
 *                   and Wastage (Vista: Closing = Opening + Received − Sales − Wastage),
 *                   unless the admin typed the closing itself
 *   Variance      = Physical closing − Vista closing        (the sheet's L)
 *
 * Complimentary and Return to store are kept as typed (they are in no formula, as on the sheet).
 */
export function computeRow(s: RowSource, adjustments: Adjustments): ClosingRow {
  const changed: AdjustField[] = [];
  const pick = (field: QuantityField, base: number | null): number | null => {
    const key = adjustmentKey(field, s.name);
    if (!Object.hasOwn(adjustments, key)) return base;
    const v = adjustments[key];
    if (v !== null && typeof v !== "number") return base;
    changed.push(field);
    return v;
  };
  const opening = pick("opening", s.opening);
  const transfers = pick("transfers", s.transfers);
  const adjustmentsQty = pick("adjustments", s.adjustments);
  const staffReceipt = pick("receipt", s.staffReceipt);
  const complimentary = pick("complimentary", null);
  const wastage = pick("wastage", s.wastage);
  const staffRejection = pick("rejection", s.staffRejection);
  const sales = pick("sales", s.sales);
  const typedClosing = pick("vistaClosing", s.vistaClosing);
  const physical = pick("physical", s.physical);
  const returnToStore = pick("returnToStore", null);
  const noteKey = adjustmentKey("note", s.name);
  const noteValue = adjustments[noteKey];
  const note = typeof noteValue === "string" && noteValue.trim() ? noteValue.trim() : null;
  if (note !== null) changed.push("note");

  const received = sum([s.receipt, transfers, adjustmentsQty]);
  const baseReceived = sum([s.receipt, s.transfers, s.adjustments]);
  const moved = (["opening", "transfers", "adjustments", "sales", "wastage"] as const).some((f) => changed.includes(f));
  let vistaClosing = typedClosing;
  if (!changed.includes("vistaClosing") && moved) {
    vistaClosing = exact(
      m(s.vistaClosing) + (m(opening) - m(s.opening)) + (m(received) - m(baseReceived)) - (m(sales) - m(s.sales)) - (m(wastage) - m(s.wastage)),
    );
  }

  const row: ClosingRow = {
    slNo: s.slNo,
    group: s.group,
    name: s.name,
    inReport: s.inReport,
    opening,
    received,
    receipt: s.receipt,
    transfers,
    adjustments: adjustmentsQty,
    sales,
    wastage,
    vistaClosing,
    physical,
    variance: variance(physical, vistaClosing),
    rawVariance: variance(physical, vistaClosing),
    prevShortage: null,
    remark: s.remark,
    notCounted: s.ready && physical === null && (vistaClosing ?? 0) !== 0,
    flags: s.flags,
    total: null,
    complimentary,
    returnToStore,
    note,
    staff: s.physical,
    physicalOpening: s.physicalOpening ?? null,
    physicalVariance: physicalVarianceOf({
      physical,
      physicalOpening: s.physicalOpening ?? null,
      received,
      sales,
      wastage,
      vistaIn: s.vistaIn !== false,
    }),
    adjusted: changed.includes("physical"),
    staffReceipt,
    staffRejection,
    enteredReceipt: s.staffReceipt,
    enteredRejection: s.staffRejection,
    receiptAdjusted: changed.includes("receipt"),
    rejectionAdjusted: changed.includes("rejection"),
    changed,
    source: s,
  };
  row.total = totalOf(row);
  return row;
}

/**
 * The sheet's rows with the admin's adjustments applied (see computeRow). `ready`: every
 * section of the sheet has submitted (a product nobody counted while Vista has stock is
 * then flagged as not counted).
 */
export function applyAdjustments(
  rows: StockRow[],
  adjustments: Adjustments,
  ready: boolean,
  staff: StaffFigures = new Map(),
  /** The sheet's physical opening by vistaKey (null: not entered) and whether its Vista report is in. */
  opening: { figures: Map<string, number> | null; vistaIn: boolean } = { figures: null, vistaIn: true },
): ClosingRow[] {
  return rows.map((row) =>
    computeRow(
      rowSource(row, ready, staff.get(vistaKey(row.name)), {
        physicalOpening: opening.figures?.get(vistaKey(row.name)) ?? null,
        vistaIn: opening.vistaIn,
      }),
      adjustments,
    ),
  );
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

/**
 * The overall sheet: the locations' rows (as shown, the admin's changes included) added
 * product by product. The Vista figures are added only when every location has its
 * report (`withVista`), else left blank; Total and Variance are worked out from the sums.
 * `carry`: each location's checkbox. When any is on, the overall Prev. Shift Difference is
 * the shortages of those locations (what they take off) and Variance takes it off; when
 * none is, it adds every location's shortage, for reference only.
 */
export function combineLocations(locations: ClosingRow[][], opts: { withVista: boolean; ready: boolean; carry?: boolean[]; labels?: string[] }): ClosingRow[] {
  const carrying = opts.carry?.some(Boolean) ?? false;
  const [first] = locations;
  if (!first) return [];
  return first.map((row, i) => {
    const all = locations.map((rows) => rows[i]);
    if (all.some((r) => !r || vistaKey(r.name) !== vistaKey(row.name))) throw new Error(`Row ${i + 1} does not match across locations`);
    const inReport = opts.withVista && all.some((r) => r.inReport);
    const vistaField = (f: "opening" | "received" | "receipt" | "transfers" | "adjustments" | "sales" | "wastage" | "vistaClosing") =>
      opts.withVista ? sum(all.map((r) => r[f])) : null;
    const physical = sum(all.map((r) => r.physical));
    const vistaClosing = vistaField("vistaClosing");
    const raw = variance(physical, vistaClosing);
    const prevShortage = sum(all.map((r, k) => (!carrying || opts.carry![k] ? r.prevShortage : null)));
    // Physical variance, worked out from the overall row's own sums (as the download's formula does). Every
    // location must either have its own physical variance or hold nothing of the product (no count, no opening,
    // no Vista movement); else it is blank. So it always equals the locations' variances added.
    const physicalOpening = sum(all.map((r) => r.physicalOpening));
    const holdsNothing = (r: ClosingRow) =>
      r.physical === null && r.physicalOpening === null && [r.received, r.sales, r.wastage].every((v) => v === null || v === 0);
    const physicalVariance = all.some((r) => r.physicalVariance === null && !holdsNothing(r))
      ? null
      : physicalVarianceOf({
          physical,
          physicalOpening,
          received: vistaField("received"),
          sales: vistaField("sales"),
          wastage: vistaField("wastage"),
          vistaIn: opts.withVista && opts.ready,
        });
    const changed = ADJUST_FIELDS.filter((f) => all.some((r) => isChanged(r, f)));
    // Each location's share of the variance, with the same blanks-as-0 sums as above.
    const parts: VariancePart[] =
      raw === null
        ? []
        : all.flatMap((r, k) => {
            const taken = carrying && opts.carry![k] ? r.prevShortage : null;
            if (r.physical === null && r.vistaClosing === null && taken === null) return [];
            return [
              {
                location: opts.labels?.[k] ?? `Location ${k + 1}`,
                physical: r.physical,
                vistaClosing: r.vistaClosing,
                prevShortage: taken,
                variance: exact(m(r.physical) - m(r.vistaClosing) - m(taken)),
              },
            ];
          });
    const out: ClosingRow = {
      slNo: row.slNo,
      group: row.group,
      name: row.name,
      inReport,
      opening: vistaField("opening"),
      received: vistaField("received"),
      receipt: vistaField("receipt"),
      transfers: vistaField("transfers"),
      adjustments: vistaField("adjustments"),
      sales: vistaField("sales"),
      wastage: vistaField("wastage"),
      vistaClosing,
      physical,
      variance: raw === null ? null : carrying ? exact(toMilli(raw) - m(prevShortage)) : raw,
      rawVariance: raw,
      prevShortage,
      remark: opts.withVista && !inReport ? "Not in Vista report" : null,
      notCounted: opts.ready && physical === null && (vistaClosing ?? 0) !== 0,
      flags: inReport ? [...new Set(all.flatMap((r) => r.flags))] : [],
      total: null,
      complimentary: sum(all.map((r) => r.complimentary)),
      returnToStore: sum(all.map((r) => r.returnToStore)),
      note: null,
      staff: sum(all.map((r) => r.staff)),
      physicalOpening,
      physicalVariance,
      adjusted: all.some((r) => r.adjusted),
      staffReceipt: sum(all.map((r) => r.staffReceipt)),
      staffRejection: sum(all.map((r) => r.staffRejection)),
      enteredReceipt: sum(all.map((r) => r.enteredReceipt)),
      enteredRejection: sum(all.map((r) => r.enteredRejection)),
      receiptAdjusted: all.some((r) => r.receiptAdjusted),
      rejectionAdjusted: all.some((r) => r.rejectionAdjusted),
      changed,
      source: null,
      parts,
    };
    out.total = totalOf(out);
    return out;
  });
}

/**
 * One line saying where an overall variance comes from, e.g.
 * "Short 1 in Lobby + Lounge, excess 1 in Gold" (balanced locations left out).
 */
export function varianceSummary(parts: Pick<VariancePart, "location" | "variance">[]): string {
  const off = parts.filter((p) => p.variance !== 0);
  if (off.length === 0) return "Balanced in every location";
  const text = off.map((p) => `${p.variance < 0 ? "short" : "excess"} ${formatQuantity(Math.abs(p.variance))} in ${p.location}`).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The previous shift's differences on a sheet, by vistaKey: each product's raw variance
 * (Physical − Vista closing), shortage or excess, where it was not zero. Raw, so each
 * shift's carry is the whole gap between Vista and the shelf and its own variance is
 * only what changed during that shift.
 */
export function differencesOf(rows: Pick<ClosingRow, "name" | "rawVariance" | "variance">[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    // Rows from before the checkbox existed have no rawVariance: their variance was raw.
    const raw = r.rawVariance === undefined ? r.variance : r.rawVariance;
    if (raw !== null && raw !== 0) out.set(vistaKey(r.name), raw);
  }
  return out;
}

/**
 * Puts the previous shift's difference on each row and, when `carry` is on, takes it off
 * the variance: Variance = (Physical − Vista closing) − previous difference. The Vista
 * opening is the previous shift's Vista closing, so its difference shows again here
 * unless it is taken off.
 */
export function carryShortage(rows: ClosingRow[], previous: Map<string, number>, carry: boolean): ClosingRow[] {
  return rows.map((r) => withShortage(r, previous.get(vistaKey(r.name)) ?? null, carry));
}

/** One row of `carryShortage`: its previous difference, taken off its raw variance when `carry` is on. */
export function withShortage(row: ClosingRow, prevShortage: number | null, carry: boolean): ClosingRow {
  const net = carry && prevShortage !== null && row.rawVariance !== null ? exact(toMilli(row.rawVariance) - toMilli(prevShortage)) : row.rawVariance;
  return { ...row, prevShortage, variance: net };
}

/**
 * A locked sheet's rows with the previous shift's difference as it is now. The lock keeps every
 * figure of the sheet itself, but its Prev. shift difference comes from another sheet: when a
 * past shift's physical closing is corrected later (for example a shift nobody counted, entered
 * by the office the next day), the following shift shows the corrected difference, and its
 * variance follows it when the locked sheet had the checkbox on. A row whose difference changed
 * since the lock says what it was then.
 */
export function followPrevious(rows: ClosingRow[], previous: Map<string, number>, carry: boolean): ClosingRow[] {
  return rows.map((r) => {
    const now = previous.get(vistaKey(r.name)) ?? null;
    if (now === r.prevShortage) return r;
    const was = r.prevShortage === null ? "blank" : fromMilli(toMilli(r.prevShortage));
    const next = withShortage(r, now, carry);
    return { ...next, flags: [...r.flags.filter((f) => !f.startsWith(PREV_WAS)), `${PREV_WAS} ${was} when the sheet was locked`] };
  });
}

const PREV_WAS = "Prev. shift difference was";

/** Red for a shortage, white when it balances, green for an excess; none without both figures. */
export function toneOf(row: Pick<ClosingRow, "variance">): Tone {
  if (row.variance === null) return "none";
  return row.variance < 0 ? "short" : row.variance > 0 ? "excess" : "even";
}

/** Physical variance's colour, by the same rule as the Vista variance. */
export function physicalToneOf(row: Pick<ClosingRow, "physicalVariance">): Tone {
  return toneOf({ variance: row.physicalVariance });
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
  const s: ClosingSummary = {
    short: 0,
    even: 0,
    excess: 0,
    open: 0,
    adjusted: 0,
    notCounted: 0,
    shortQty: 0,
    excessQty: 0,
  };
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
  /** The sheet's checkbox when it was locked: the previous shift's difference was taken off. */
  carry?: boolean;
  staffNames: string[];
  /** Sections counted into the sheet. */
  counted: string[];
  /** Kitchen sheet: the products whose figures it took from the Lobby report. */
  fromLobby?: string[];
  /**
   * The products the sheet listed, under their categories, when it was locked (so it keeps
   * them). Sheets locked before categories have none: they listed the paper sheet's products.
   */
  sheet?: CatalogGroup[];
};

const isNum = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));
/** A figure added after a snapshot may have been kept: missing or malformed reads as blank. */
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A stored snapshot, or null when it is missing or malformed. */
/** A product added to the sheet after a snapshot was taken: blank on that locked sheet. */
function blankSnapshotRow(name: string, slNo: number): ClosingRow {
  const group = "";
  return {
    ...computeRow(
      {
        slNo,
        group,
        name,
        inReport: false,
        opening: null,
        receipt: null,
        transfers: null,
        adjustments: null,
        sales: null,
        wastage: null,
        vistaClosing: null,
        physical: null,
        staffReceipt: null,
        staffRejection: null,
        physicalOpening: null,
        ready: false,
        remark: null,
        flags: [],
      },
      {},
    ),
    source: null,
  };
}

/** The row holds something worth showing: a Vista figure, a count, a staff entry or a change. */
const hasFigures = (r: ClosingRow) =>
  r.inReport ||
  r.physical !== null ||
  r.physicalOpening !== null ||
  r.staffReceipt !== null ||
  r.staffRejection !== null ||
  r.complimentary !== null ||
  r.returnToStore !== null ||
  r.note !== null ||
  changedByAdmin(r);

/**
 * A sheet's rows as that sheet lists them (vista-products SHEET_GROUPS): its products
 * under its groups, numbered 1, 2, 3… Any other product that holds a figure on this
 * sheet (a Vista figure, a count, a staff entry or a change) is added at the end of its
 * group, so nothing on the sheet is ever hidden.
 */
export function sheetRows(groups: { title: string; products: string[] }[], rows: ClosingRow[]): ClosingRow[] {
  const byKey = new Map(rows.map((r) => [vistaKey(r.name), r]));
  const listed = new Set<string>();
  const out = groups.map((g) => ({
    title: g.title,
    rows: g.products.flatMap((name) => {
      const key = vistaKey(name);
      const row = byKey.get(key);
      if (!row || listed.has(key)) return [];
      listed.add(key);
      return [row];
    }),
  }));
  for (const row of rows) {
    if (listed.has(vistaKey(row.name)) || !hasFigures(row)) continue;
    let group = out.find((g) => g.title === row.group);
    if (!group) out.push((group = { title: row.group, rows: [] }));
    group.rows.push(row);
  }
  let slNo = 0;
  return out.flatMap((g) => g.rows.map((r) => ({ ...r, group: g.title, slNo: ++slNo })));
}

export function readSnapshot(value: unknown, products: number | readonly string[]): ClosingSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<ClosingSnapshot>;
  if (!Array.isArray(v.rows)) return null;
  // Given a count, the snapshot must have that many rows. Given the product list, it may lack products added to
  // the sheet later (they read as blank) and hold products no longer on it (kept, after the list's products).
  if (typeof products === "number" && v.rows.length !== products) return null;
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
  // list was reordered still lines up with the other sheets (src/lib/data/closing.ts adds the products a
  // locked sheet holds to the list); products it does not name follow in the snapshot's order.
  let rows = v.rows;
  if (typeof products !== "number") {
    const byKey = new Map(rows.map((r) => [vistaKey(r.name), r]));
    if (byKey.size !== rows.length) return null;
    const known = new Set(products.map(vistaKey));
    rows = [
      ...products.map((name, i) => byKey.get(vistaKey(name)) ?? blankSnapshotRow(name, i + 1)),
      ...rows.filter((r) => !known.has(vistaKey(r.name))),
    ] as typeof rows;
  }
  return {
    rows: rows.map((r) => {
      const out: ClosingRow = {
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
        // Snapshots from before the checkbox: the variance was the raw one, nothing carried.
        rawVariance: r.rawVariance === undefined ? num(r.variance) : num(r.rawVariance),
        prevShortage: num(r.prevShortage),
        // Snapshots from before the physical opening: blank.
        physicalOpening: num(r.physicalOpening),
        physicalVariance: num(r.physicalVariance),
        flags: strings(r.flags),
        adjusted: r.adjusted === true,
        inReport: r.inReport === true,
        // Snapshots from before every column could be changed: the blank columns stay blank.
        complimentary: num(r.complimentary),
        returnToStore: num(r.returnToStore),
        note: typeof r.note === "string" && r.note.trim() ? r.note.trim().slice(0, NOTE_MAX) : null,
        changed: Array.isArray(r.changed) ? ADJUST_FIELDS.filter((f) => (r.changed as unknown[]).includes(f)) : [],
        total: null,
        // A locked sheet is shown as it was locked, never worked out again.
        source: null,
      };
      out.total = typeof r.total === "number" && Number.isFinite(r.total) ? r.total : totalOf(out);
      return out;
    }),
    carry: v.carry === true,
    staffNames: strings(v.staffNames),
    counted: strings(v.counted),
    fromLobby: strings(v.fromLobby),
    ...(readSheetGroups(v.sheet) ? { sheet: readSheetGroups(v.sheet)! } : {}),
  };
}

/** A snapshot's listed products (see ClosingSnapshot.sheet), or null when missing or malformed. */
function readSheetGroups(value: unknown): CatalogGroup[] | null {
  if (!Array.isArray(value)) return null;
  const ok = value.every((g) => g && typeof g.title === "string" && Array.isArray(g.products) && g.products.every((p: unknown) => typeof p === "string"));
  return ok ? (value as CatalogGroup[]).map((g) => ({ title: g.title, products: [...g.products] })) : null;
}

/** The products a stored snapshot holds, with their groups (to work out the period with them). */
export function snapshotProducts(value: unknown): { name: string; group: string }[] {
  const rows = (value as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r): r is { name: string; group?: unknown } => !!r && typeof r.name === "string")
    .map((r) => ({ name: r.name, group: typeof r.group === "string" ? r.group : "" }));
}
