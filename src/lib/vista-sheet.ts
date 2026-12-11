import { VISTA_GROUPS, vistaKey } from "./vista-products";

/**
 * Filling the Vista "Stock Closing Sheet" from the staff closing counts.
 *
 * Only the "Physical Closing" column is filled: it is the staff's physical closing
 * count. Every other column (opening, received, sales, Vista closing, variance, …)
 * comes from Vista and is left empty. Lobby and Lounge share one sheet: a product's
 * physical closing there is the Lobby count plus the Lounge count.
 *
 * Pure, so it is unit-tested; quantities are added in integer thousandths (the
 * counts have at most 3 decimals), so sums are exact.
 */

export type VistaSheetKey = "kitchen" | "gold" | "lobby-lounge";

export const VISTA_SHEETS: {
  key: VistaSheetKey;
  title: string;
  slugs: string[];
}[] = [
  { key: "kitchen", title: "Kitchen", slugs: ["kitchen"] },
  { key: "gold", title: "Gold", slugs: ["gold"] },
  { key: "lobby-lounge", title: "Lobby + Lounge", slugs: ["lobby", "lounge"] },
];

/** The sheets filled from an uploaded Vista file (Gold, and Lobby + Lounge). */
export const UPLOAD_SHEETS = ["gold", "lobby-lounge"] as const satisfies readonly VistaSheetKey[];

export const isVistaSheetKey = (v: unknown): v is VistaSheetKey =>
  VISTA_SHEETS.some((s) => s.key === v);

/** The part of a stock entry the sheet needs. */
export type VistaEntry = {
  sectionId: string;
  status: string;
  closingStaffName: string | null;
  closedAt: Date | null;
  items: { productId: string; productName: string; closing: number | null }[];
};

export type VistaRow = {
  slNo: number;
  group: string;
  name: string;
  /** Sum of the sections' closing counts; null when no section of this sheet counted it. */
  physicalClosing: number | null;
};

export type FilledVistaSheet = {
  key: VistaSheetKey;
  title: string;
  date: string;
  /** Every section of the sheet has submitted its closing count. */
  ready: boolean;
  /** Section names whose closing count is not submitted (or whose section is missing). */
  waitingFor: string[];
  /** Closing submitted but not yet closed by the admin, so staff may still edit. */
  notClosed: string[];
  /** Closing staff, in section order, without repeats. */
  staffNames: string[];
  rows: VistaRow[];
  /** Sheet products that none of the sheet's sections counted that day (left blank). */
  notCounted: string[];
  /** Products counted by the sheet's sections that are not on the Vista sheet. */
  notOnSheet: string[];
};

export const MILLI = 1000;
const toMilli = (q: number) => Math.round(q * MILLI);

export type ClosingTotals = {
  ready: boolean;
  waitingFor: string[];
  notClosed: string[];
  staffNames: string[];
  /** vistaKey(product name) → summed closing, in thousandths. */
  totals: Map<string, number>;
  /** Counted products not in `productNames` (by their counted name). */
  unmatched: string[];
};

/**
 * Sums the closing counts of a sheet's sections, by product name (vistaKey of the
 * product's current name, via `productNames`). Shared by the generated sheet and
 * the uploaded Vista sheet.
 */
export function closingTotals(opts: {
  key: VistaSheetKey;
  /** Count only these sections (default: the sheet's sections). */
  slugs?: string[];
  /** All sections (any order); matched by slug. */
  sections: { id: string; name: string; slug: string }[];
  /** The date's entries (any sections). */
  entries: VistaEntry[];
  /** Product id → name of the products that may be filled. */
  productNames: Map<string, string>;
}): ClosingTotals {
  const sheet = VISTA_SHEETS.find((s) => s.key === opts.key);
  if (!sheet) throw new Error(`Unknown Vista sheet: ${opts.key}`);

  const waitingFor: string[] = [];
  const notClosed: string[] = [];
  const staffNames: string[] = [];
  const done: VistaEntry[] = [];
  for (const slug of opts.slugs ?? sheet.slugs) {
    const section = opts.sections.find((s) => s.slug === slug);
    if (!section) {
      waitingFor.push(slug);
      continue;
    }
    const entry = opts.entries.find((e) => e.sectionId === section.id);
    if (!entry || entry.status !== "COMPLETED") {
      waitingFor.push(section.name);
      continue;
    }
    done.push(entry);
    if (!entry.closedAt) notClosed.push(section.name);
    const name = entry.closingStaffName?.trim();
    if (name && !staffNames.includes(name)) staffNames.push(name);
  }

  const totals = new Map<string, number>();
  const unmatched: string[] = [];
  for (const entry of done) {
    for (const item of entry.items) {
      const name = opts.productNames.get(item.productId);
      if (name === undefined) {
        if (!unmatched.includes(item.productName)) unmatched.push(item.productName);
        continue;
      }
      if (item.closing === null) continue;
      const key = vistaKey(name);
      totals.set(key, (totals.get(key) ?? 0) + toMilli(item.closing));
    }
  }
  return { ready: waitingFor.length === 0, waitingFor, notClosed, staffNames, totals, unmatched };
}

export function fillVistaSheet(opts: {
  key: VistaSheetKey;
  /** Sections to add together (default: the sheet's sections). */
  slugs?: string[];
  /** Title (default: the sheet's title). */
  title?: string;
  date: string;
  /** All sections (any order); matched by slug. */
  sections: { id: string; name: string; slug: string }[];
  /** The date's entries (any sections). */
  entries: VistaEntry[];
  /** Product id → name for products whose name is on the sheet (vistaKey match). */
  productNames: Map<string, string>;
}): FilledVistaSheet {
  const sheet = VISTA_SHEETS.find((s) => s.key === opts.key)!;
  const { waitingFor, notClosed, staffNames, totals, unmatched: notOnSheet } = closingTotals(opts);

  const ready = waitingFor.length === 0;
  const rows: VistaRow[] = [];
  const notCounted: string[] = [];
  let slNo = 0;
  for (const group of VISTA_GROUPS) {
    for (const name of group.products) {
      const milli = ready ? totals.get(vistaKey(name)) : undefined;
      if (ready && milli === undefined) notCounted.push(name);
      rows.push({
        slNo: ++slNo,
        group: group.title,
        name,
        physicalClosing: milli === undefined ? null : milli / MILLI,
      });
    }
  }

  return {
    key: sheet.key,
    title: opts.title ?? sheet.title,
    date: opts.date,
    ready,
    waitingFor,
    notClosed,
    staffNames,
    rows,
    notCounted: ready ? notCounted : [],
    notOnSheet,
  };
}

/** The Vista figures of one product (see vista-report.ts); older uploads hold only vistaClosing. */
export type StoredFigures = {
  name: string;
  inReport?: boolean;
  opening?: number | null;
  received?: number | null;
  sales?: number | null;
  wastage?: number | null;
  vistaClosing: number | null;
};

export type StockRow = {
  slNo: number;
  group: string;
  name: string;
  /** In the uploaded Vista report. */
  inReport: boolean;
  opening: number | null;
  received: number | null;
  sales: number | null;
  wastage: number | null;
  vistaClosing: number | null;
  /** Staff closing count (sheet's sections added); null until closing is submitted or when not counted. */
  physical: number | null;
  /** Physical − Vista closing; null without a physical count or a Vista closing. */
  variance: number | null;
  remark: string | null;
};

/**
 * One row per sheet product: the uploaded Vista figures (null without an upload) and
 * the physical closing. Variance = Physical − Vista Closing, exact. With `staff`, the
 * Received and Wastage columns are the staff's receipts and rejections instead of
 * Vista's (blank where none was entered).
 */
export function stockRows(
  sheet: FilledVistaSheet,
  figures: StoredFigures[] | null,
  staff?: Map<string, { receipt: number | null; rejection: number | null }>,
): StockRow[] {
  const byKey = new Map((figures ?? []).map((f) => [vistaKey(f.name), f]));
  return sheet.rows.map((row) => {
    const f = figures ? byKey.get(vistaKey(row.name)) : undefined;
    const inReport = f ? (f.inReport ?? f.vistaClosing !== null) : false;
    const vistaClosing = inReport ? (f!.vistaClosing ?? null) : null;
    const physical = row.physicalClosing;
    const mine = staff?.get(vistaKey(row.name));
    const remarks: string[] = [];
    if (figures && !inReport) remarks.push("Not in Vista report");
    if (sheet.ready && physical === null && (vistaClosing ?? 0) !== 0) remarks.push("Not counted");
    return {
      slNo: row.slNo,
      group: row.group,
      name: row.name,
      inReport,
      opening: inReport ? (f!.opening ?? null) : null,
      received: staff ? (mine?.receipt ?? null) : inReport ? (f!.received ?? null) : null,
      sales: inReport ? (f!.sales ?? null) : null,
      wastage: staff ? (mine?.rejection ?? null) : inReport ? (f!.wastage ?? null) : null,
      vistaClosing,
      physical,
      variance:
        physical === null || !inReport || vistaClosing === null
          ? null
          : (toMilli(physical) - toMilli(vistaClosing)) / MILLI,
      remark: remarks.length ? remarks.join("; ") : null,
    };
  });
}
