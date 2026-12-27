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
 * (Excel columns: the name is A, then report column (A) is Excel B, … (L) is Excel M.)
 *
 * Only quantities are used. On the stock closing sheet (the closing guide):
 *
 *   Opening Stock = (A) Opening                     [Excel B]
 *   Received      = (B) + (C) + (D)                 [Excel C + D + E]
 *   Wastage       = (I) Wastage                     [Excel J, as Vista's heading says]
 *   Sales         = (G) Total Usage − (I) Wastage   [Excel H − J]
 *   Vista Closing = (E) Closing                     [Excel F]
 *
 * Finding a product: by its whole name, ignoring case and repeated spaces. A name
 * can be listed twice (a stock record and a sales record); the stock record is the
 * row with any of (A)–(K) [Excel B–L] not zero. Two stock records for one name stop
 * the upload: they are shown, never picked or added.
 *
 * Checks, per product: Opening + Received − Sales − Wastage + (F) Cost Move
 * [Excel G] = Vista Closing within 0.02; negative opening or closing; (J) Stocktake
 * Adjust [Excel K] not zero. Quantities are read from the text exactly and kept in
 * thousandths, so nothing is rounded.
 */

export const MILLI = 1000;

export type ReportItem = {
  name: string;
  /** The row in the report (1-based), to point at it. */
  row: number;
  /** Thousandths. */
  opening: number;
  receipt: number;
  transfers: number;
  adjustments: number;
  closing: number;
  costMove: number;
  usage: number;
  overCounter: number;
  wastage: number;
  stocktake: number;
  preMade: number;
  salesQty: number;
};

export type CostOfSalesReport = {
  sheetName: string;
  /** The stock location heading (e.g. "LOBBY"), when found. */
  location: string | null;
  /** The report period's start date (YYYY-MM-DD), when the export includes it. */
  reportDate: string | null;
  /** The report period as printed, e.g. "09-12-2026 06:00 AM – 09-12-2026 06:10 PM". */
  reportPeriod: string | null;
  /** When Vista printed the report ("DD-MM-YYYY HH:MM:SS"), when found. */
  printedAt: string | null;
  items: ReportItem[];
};

/** Per sheet product: the Vista figures (numbers, not thousandths); null when not in the report. */
export type StockFigures = {
  name: string;
  inReport: boolean;
  /** The guide's checks that failed for this product (shown, not corrected). */
  flags?: string[];
  opening: number | null;
  received: number | null;
  sales: number | null;
  wastage: number | null;
  vistaClosing: number | null;
  /** Received split as in the report: (B) Receipt, (C) Transfers, (D) Adjustments. */
  receipt?: number | null;
  transfers?: number | null;
  adjustments?: number | null;
};

export type ReportMatch = {
  rows: StockFigures[];
  /** Sheet products not found in the report. */
  notInReport: string[];
  /** Products failing Opening + Received − Sales − Wastage + Cost Move = Vista Closing (±0.02). */
  mismatched: string[];
  /** Products with a negative opening or closing stock. */
  negative: string[];
  /** Products whose Stocktake Adjust is not zero. */
  stocktake: string[];
};

/** What the upload route reports back. */
export type VistaUploadResult = {
  title: string;
  date: string;
  fileName: string;
  location: string | null;
  reportDate: string | null;
  reportPeriod: string | null;
  printedAt: string | null;
  /** Report item rows read. */
  items: number;
  /** Sheet products found in the report. */
  matched: number;
  notInReport: string[];
  mismatched: string[];
  negative: string[];
  stocktake: string[];
  /** Every product in the report has no sales: the period probably misses the shift. */
  noSales: boolean;
  /** The previous shift whose Vista closing the opening was compared with, e.g. "Morning 15-12-2026". */
  previous: string | null;
  /** Products whose opening is not the previous shift's Vista closing. */
  openingDiffers: string[];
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
  let reportPeriod: string | null = null;
  let printedAt: string | null = null;
  let firstItemRow = -1;

  grid.rows.forEach((row, r) => {
    if (isItemRow(row)) {
      if (firstItemRow < 0) firstItemRow = r;
      const q = (c: number) => quantityMilli(row[c])!;
      items.push({
        name: text(row[0]),
        row: r + 1,
        opening: q(1),
        receipt: q(2),
        transfers: q(3),
        adjustments: q(4),
        closing: q(5),
        costMove: q(6),
        usage: q(7),
        overCounter: q(8),
        wastage: q(9),
        stocktake: q(10),
        preMade: q(11),
        salesQty: q(12),
      });
      return;
    }
    const cells = row.filter(filled).map((v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : String(v)));
    const joined = cells.join("  ");
    const from = /From:\s*(?:\w+,\s*)?(\d{1,2}-\d{1,2}-\d{4})/i.exec(joined);
    if (from && !reportDate) reportDate = ddmmyyyyToIso(from[1]);
    const span = /From:\s*(?:\w+,\s*)?(\d{1,2}-\d{1,2}-\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)?)\s+(?:Until|To):\s*(?:\w+,\s*)?(\d{1,2}-\d{1,2}-\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)?)/i.exec(joined);
    if (span && !reportPeriod) reportPeriod = `${span[1].trim()} – ${span[2].trim()}`;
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
  return { sheetName: grid.name, location, reportDate, reportPeriod, printedAt, items };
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

/** Excel B–L: a row with any of them not zero is a stock record (else a sales record). */
const STOCK_FIELDS = [
  "opening",
  "receipt",
  "transfers",
  "adjustments",
  "closing",
  "costMove",
  "usage",
  "overCounter",
  "wastage",
  "stocktake",
  "preMade",
] as const;
export const isStockRecord = (item: ReportItem) => STOCK_FIELDS.some((f) => item[f] !== 0);

/** The guide's tolerance for its closing check: 0.02. */
const TOLERANCE = 20;

const fmt = (m: number) => String(m / MILLI);

/** The report's figures for each sheet product, in sheet order. */
export function matchReport(report: CostOfSalesReport, products: string[] = VISTA_PRODUCTS): ReportMatch {
  const byKey = new Map<string, ReportItem[]>();
  for (const item of report.items) {
    const key = vistaKey(item.name);
    byKey.set(key, [...(byKey.get(key) ?? []), item]);
  }

  const out: ReportMatch = { rows: [], notInReport: [], mismatched: [], negative: [], stocktake: [] };
  const conflicts: string[] = [];
  const n = (m: number) => m / MILLI;
  for (const name of products) {
    const hits = byKey.get(vistaKey(name)) ?? [];
    if (hits.length === 0) {
      out.notInReport.push(name);
      out.rows.push({ name, inReport: false, opening: null, received: null, sales: null, wastage: null, vistaClosing: null });
      continue;
    }
    const stock = hits.filter(isStockRecord);
    if (stock.length > 1) {
      conflicts.push(
        `${name}: ${stock
          .map((s) => `row ${s.row} (opening ${fmt(s.opening)}, closing ${fmt(s.closing)})`)
          .join(" and ")}`,
      );
      continue;
    }
    // The stock record; a name listed only with B–L all zero reads as zeros either way.
    const s = stock[0] ?? hits[0];
    const received = s.receipt + s.transfers + s.adjustments;
    const sales = s.usage - s.wastage;
    const flags: string[] = [];
    if (Math.abs(s.opening + received - sales - s.wastage + s.costMove - s.closing) > TOLERANCE) {
      out.mismatched.push(name);
      flags.push("Vista figures do not add up to the closing");
    }
    if (s.opening < 0 || s.closing < 0) {
      out.negative.push(name);
      flags.push(s.opening < 0 && s.closing < 0 ? "Negative opening and closing" : s.opening < 0 ? "Negative opening" : "Negative closing");
    }
    if (s.stocktake !== 0) {
      out.stocktake.push(name);
      flags.push(`Stocktake adjust ${fmt(s.stocktake)}`);
    }
    out.rows.push({
      name,
      inReport: true,
      ...(flags.length ? { flags } : {}),
      opening: n(s.opening),
      received: n(received),
      receipt: n(s.receipt),
      transfers: n(s.transfers),
      adjustments: n(s.adjustments),
      sales: n(sales),
      wastage: n(s.wastage),
      vistaClosing: n(s.closing),
    });
  }
  if (conflicts.length)
    throw new ReportError(
      `Two stock records in the report for the same product, so nothing was saved. Check them in Vista: ${conflicts.join("; ")}.`,
    );
  return out;
}

/**
 * Checks that a shift's report follows on from the previous shift's: each product's
 * opening should be the previous shift's Vista closing (same sheet), and a shift
 * normally has some sales. Either failing usually means the report's From / Until
 * times in Vista miss the shift. Warnings only: the report is still saved.
 */
export function continuityOf(
  rows: Pick<StockFigures, "name" | "inReport" | "opening" | "sales">[],
  previous: { name: string; vistaClosing: number | null }[] | null,
): { noSales: boolean; openingDiffers: string[] } {
  const inReport = rows.filter((r) => r.inReport);
  const noSales = inReport.length > 0 && inReport.every((r) => !r.sales);
  const closing = new Map((previous ?? []).map((p) => [vistaKey(p.name), p.vistaClosing]));
  const openingDiffers = previous
    ? inReport
        .filter((r) => {
          const c = closing.get(vistaKey(r.name));
          return r.opening != null && c != null && Math.round(r.opening * MILLI) !== Math.round(c * MILLI);
        })
        .map((r) => r.name)
    : [];
  return { noSales, openingDiffers };
}
