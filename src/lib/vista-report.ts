import { VISTA_PRODUCTS, vistaKey } from "./vista-products";
import type { CellValue, Grid } from "./xls-read";

/**
 * The Vista "Cost of Sales Report - Detail" (exported as .xls), read for the stock
 * closing sheet.
 *
 * Each item row of the export holds, after the item name, the quantity figures
 * (report columns A–K), the quantity sold (L), then the same figures at cost:
 *
 *   col  1 (A) Opening Stock     col  7 (G) Total Stock Usage
 *   col  2 (B) Receipt           col  8 (H) Over the Counter
 *   col  3 (C) Transfers         col  9 (I) Wastage
 *   col  4 (D) Adjustments       col 10 (J) Stocktake Adjust
 *   col  5 (E) Closing Stock     col 11 (K) Items Pre-Made
 *   col  6 (F) Cost Move         col 12 (L) Sales (quantity)
 *   cols 13–23: the cost figures of A–K, then revenue and percentages.
 *
 * Only quantities are used. Vista's own check: Closing = Opening + Receipt +
 * Transfers + Adjustments − Total Stock Usage. On the stock closing sheet:
 *
 *   Opening Stock = A
 *   Received      = B + C + D       (receipts, transfers in/out, adjustments)
 *   Wastage       = I
 *   Sales         = G − I           (all other stock usage)
 *   Vista Closing = E               (so Opening + Received − Sales − Wastage = Vista Closing)
 *
 * The report lists every Vista item; only the sheet's products are taken (matched by
 * name, ignoring case and extra spaces). An item listed more than once (e.g. under
 * a stock group and a menu group) has its figures added together. Quantities are
 * read from the text exactly and kept in thousandths, so nothing is rounded.
 */

export const MILLI = 1000;

export type ReportItem = {
  name: string;
  /** Thousandths. */
  opening: number;
  receipt: number;
  transfers: number;
  adjustments: number;
  closing: number;
  usage: number;
  wastage: number;
  salesQty: number;
};

export type CostOfSalesReport = {
  sheetName: string;
  /** The stock location heading (e.g. "LOBBY"), when found. */
  location: string | null;
  /** The report period's start date (YYYY-MM-DD), when the export includes it. */
  reportDate: string | null;
  /** When Vista printed the report ("DD-MM-YYYY HH:MM:SS"), when found. */
  printedAt: string | null;
  items: ReportItem[];
};

/** Per sheet product: the Vista figures (numbers, not thousandths); null when not in the report. */
export type StockFigures = {
  name: string;
  inReport: boolean;
  opening: number | null;
  received: number | null;
  sales: number | null;
  wastage: number | null;
  vistaClosing: number | null;
};

export type ReportMatch = {
  rows: StockFigures[];
  /** Sheet products not found in the report. */
  notInReport: string[];
  /** Sheet products listed more than once in the report (figures added). */
  duplicates: string[];
  /** Products whose Vista closing does not equal opening + received − usage. */
  mismatched: string[];
};

/** What the upload route reports back. */
export type VistaUploadResult = {
  title: string;
  date: string;
  fileName: string;
  location: string | null;
  reportDate: string | null;
  printedAt: string | null;
  /** Report item rows read. */
  items: number;
  /** Sheet products found in the report. */
  matched: number;
  notInReport: string[];
  duplicates: string[];
  mismatched: string[];
};

export class ReportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReportError";
  }
}

/** A quantity, exactly, in thousandths; null when the cell is not a number. */
export function quantityMilli(v: CellValue): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * MILLI) : null;
  if (typeof v !== "string") return null;
  let t = v.trim().replace(/,/g, "");
  // Accounting-style negative: (12.50)
  const paren = /^\((.*)\)$/.exec(t);
  if (paren) t = `-${paren[1]}`;
  const m = /^([-+])?(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return null;
  const frac = (m[3] ?? "").padEnd(4, "0");
  // Round half away from zero at the 3rd decimal.
  let milli = Number(m[2]) * MILLI + Number(frac.slice(0, 3));
  if (Number(frac[3]) >= 5) milli += 1;
  return m[1] === "-" ? -milli : milli;
}

const text = (v: CellValue) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const isNumber = (v: CellValue) => quantityMilli(v) !== null;
const filled = (v: CellValue) => v !== null && !(typeof v === "string" && v.trim() === "");

function isItemRow(row: CellValue[]): boolean {
  const name = text(row[0]);
  if (!name || isNumber(row[0]) || name.toUpperCase() === "TOTAL") return false;
  for (let c = 1; c <= 23; c++) if (!isNumber(row[c] ?? null)) return false;
  return true;
}

function ddmmyyyyToIso(s: string): string | null {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function parseGrid(grid: Grid): CostOfSalesReport | null {
  const items: ReportItem[] = [];
  let location: string | null = null;
  let reportDate: string | null = null;
  let printedAt: string | null = null;
  let firstItemRow = -1;

  grid.rows.forEach((row, r) => {
    if (isItemRow(row)) {
      if (firstItemRow < 0) firstItemRow = r;
      const q = (c: number) => quantityMilli(row[c])!;
      items.push({
        name: text(row[0]),
        opening: q(1),
        receipt: q(2),
        transfers: q(3),
        adjustments: q(4),
        closing: q(5),
        usage: q(7),
        wastage: q(9),
        salesQty: q(12),
      });
      return;
    }
    const cells = row.filter(filled).map((v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : String(v)));
    const joined = cells.join("  ");
    const from = /From:\s*(?:\w+,\s*)?(\d{1,2}-\d{1,2}-\d{4})/i.exec(joined);
    if (from && !reportDate) reportDate = ddmmyyyyToIso(from[1]);
    const loc = /Stock Location:\s*(.+?)(?:\s+Item Type:|$)/i.exec(joined);
    if (loc && !location) location = loc[1].trim();
    if (/Cost of Sales Report/i.test(joined)) {
      const printed = cells.find((c) => /^\d{1,2}-\d{1,2}-\d{4} \d{1,2}:\d{2}(:\d{2})?$/.test(c));
      if (printed && !printedAt) printedAt = printed;
    }
  });
  if (items.length === 0) return null;

  // Without a "Stock Location:" line, the location is the heading above the first
  // group heading: the first row holding only a text label, followed by another.
  if (!location) {
    const labelRows = grid.rows
      .slice(0, firstItemRow)
      .map((row, r) => ({ r, cells: row.filter(filled) }))
      .filter(({ cells }) => cells.length === 1 && typeof cells[0] === "string" && !isNumber(cells[0]));
    if (labelRows.length >= 2 && labelRows[1].r === labelRows[0].r + 1)
      location = text(labelRows[0].cells[0]);
  }
  return { sheetName: grid.name, location, reportDate, printedAt, items };
}

/** Finds the Cost of Sales report in the workbook's sheets. */
export function parseCostOfSalesReport(grids: Grid[]): CostOfSalesReport {
  const found = grids.map(parseGrid).filter((r): r is CostOfSalesReport => r !== null);
  if (found.length === 0)
    throw new ReportError(
      "No item figures were found. Upload Vista's “Cost of Sales Report - Detail” exported to Excel.",
    );
  if (found.length > 1)
    throw new ReportError(
      `More than one sheet has report figures (${found.map((f) => `“${f.sheetName}”`).join(", ")}). Upload one report per location.`,
    );
  return found[0];
}

/** The report's figures for each sheet product, in sheet order. */
export function matchReport(report: CostOfSalesReport, products: string[] = VISTA_PRODUCTS): ReportMatch {
  const byKey = new Map<string, { count: number; sum: ReportItem }>();
  for (const item of report.items) {
    const key = vistaKey(item.name);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { count: 1, sum: { ...item } });
      continue;
    }
    prev.count++;
    for (const f of ["opening", "receipt", "transfers", "adjustments", "closing", "usage", "wastage", "salesQty"] as const)
      prev.sum[f] += item[f];
  }

  const out: ReportMatch = { rows: [], notInReport: [], duplicates: [], mismatched: [] };
  const n = (m: number) => m / MILLI;
  for (const name of products) {
    const hit = byKey.get(vistaKey(name));
    if (!hit) {
      out.notInReport.push(name);
      out.rows.push({ name, inReport: false, opening: null, received: null, sales: null, wastage: null, vistaClosing: null });
      continue;
    }
    const s = hit.sum;
    if (hit.count > 1) out.duplicates.push(name);
    const received = s.receipt + s.transfers + s.adjustments;
    if (s.opening + received - s.usage !== s.closing) out.mismatched.push(name);
    out.rows.push({
      name,
      inReport: true,
      opening: n(s.opening),
      received: n(received),
      sales: n(s.usage - s.wastage),
      wastage: n(s.wastage),
      vistaClosing: n(s.closing),
    });
  }
  return out;
}
