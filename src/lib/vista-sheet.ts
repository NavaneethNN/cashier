import { type Catalog, DEFAULT_CATALOG } from "./catalog";
import { vistaKey } from "./vista-products";

/**
 * Filling the Vista "Stock Closing Sheet" from the staff closing counts.
 *
 * Only the "Physical Closing" column is filled: it is the staff's physical closing
 * count. Every other column (opening, received, sales, Vista closing, variance, …)
 * comes from Vista and is left empty. Lobby and Lounge share one sheet: a product's
 * physical closing there is the Lobby count plus the Lounge count. A section that has
 * submitted its closing is filled straight away; a section still counting is listed in
 * `waitingFor` and adds its counts once it submits.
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

/**
 * The Stock Closing sheets, each with its own Vista upload: Gold, Lobby + Lounge and
 * Kitchen (the Kitchen's report is optional: without it, its products come from the
 * Lobby report).
 */
export const UPLOAD_SHEETS = ["gold", "lobby-lounge", "kitchen"] as const satisfies readonly VistaSheetKey[];
export type UploadSheet = (typeof UPLOAD_SHEETS)[number];

export const isUploadSheet = (v: unknown): v is UploadSheet => (UPLOAD_SHEETS as readonly unknown[]).includes(v);

/** How the admin pages name each sheet ("Gold", "Lobby + Lounge", "Kitchen"). */
export const sheetTitle = (key: VistaSheetKey) => VISTA_SHEETS.find((s) => s.key === key)!.title;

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
  /** Sum of the submitted sections' closing counts; null when none of them counted it. */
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
  /** Section names whose closing count is submitted (and filled in), in section order. */
  counted: string[];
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
  counted: string[];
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
  sections: { id: string; name: string; slug: string; countsStock?: boolean }[];
  /** The date's entries (any sections). */
  entries: VistaEntry[];
  /** Product id → name of the products that may be filled. */
  productNames: Map<string, string>;
}): ClosingTotals {
  const sheet = VISTA_SHEETS.find((s) => s.key === opts.key);
  if (!sheet) throw new Error(`Unknown Vista sheet: ${opts.key}`);

  const waitingFor: string[] = [];
  const counted: string[] = [];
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
      // A section set to count no stock (Admin → Sections) is never waited for.
      if (!entry && section.countsStock === false) continue;
      waitingFor.push(section.name);
      continue;
    }
    done.push(entry);
    counted.push(section.name);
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
  return { ready: waitingFor.length === 0, waitingFor, counted, notClosed, staffNames, totals, unmatched };
}

export function fillVistaSheet(opts: {
  key: VistaSheetKey;
  /** Sections to add together (default: the sheet's sections). */
  slugs?: string[];
  /** Title (default: the sheet's title). */
  title?: string;
  date: string;
  /** All sections (any order); matched by slug. */
  sections: { id: string; name: string; slug: string; countsStock?: boolean }[];
  /** The date's entries (any sections). */
  entries: VistaEntry[];
  /** Product id → name for products whose name is on the sheet (vistaKey match). */
  productNames: Map<string, string>;
  /** The Stock Closing products (default: the paper sheets' products). */
  catalog?: Catalog;
}): FilledVistaSheet {
  const sheet = VISTA_SHEETS.find((s) => s.key === opts.key)!;
  const { waitingFor, counted, notClosed, staffNames, totals, unmatched: notOnSheet } = closingTotals(opts);

  const ready = waitingFor.length === 0;
  const rows: VistaRow[] = [];
  const notCounted: string[] = [];
  // Only the sheet's own products count as missing: Kitchen-only products are not counted on Gold.
  const catalog = opts.catalog ?? DEFAULT_CATALOG;
  const onThisSheet = new Set(catalog.sheets[sheet.key].flatMap((g) => g.products));
  let slNo = 0;
  for (const group of catalog.groups) {
    for (const name of group.products) {
      // Filled from the sections that have submitted, even while another is still counting.
      const milli = totals.get(vistaKey(name));
      if (ready && milli === undefined && onThisSheet.has(name)) notCounted.push(name);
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
    counted,
    notClosed,
    staffNames,
    rows,
    notCounted: ready ? notCounted : [],
    notOnSheet,
  };
}

/**
 * The sheet title's location, naming the sections still counting when the sheet holds
 * only some sections' counts, e.g. "LOBBY (Lounge not counted yet)".
 */
export const sheetLocation = (location: string, sheet: Pick<FilledVistaSheet, "counted" | "waitingFor">) =>
  sheet.counted.length > 0 && sheet.waitingFor.length > 0
    ? `${location} (${sheet.waitingFor.join(", ")} not counted yet)`
    : location;

/** The Vista figures of one product (see vista-report.ts); older uploads hold only vistaClosing. */
export type StoredFigures = {
  name: string;
  inReport?: boolean;
  /** The closing guide's checks that failed for this product at upload. */
  flags?: string[];
  opening?: number | null;
  received?: number | null;
  sales?: number | null;
  wastage?: number | null;
  vistaClosing: number | null;
  /** Received split as in the report (uploads before Dec 2026 do not have it). */
  receipt?: number | null;
  transfers?: number | null;
  adjustments?: number | null;
};

export type StockRow = {
  slNo: number;
  group: string;
  name: string;
  /** In the uploaded Vista report. */
  inReport: boolean;
  opening: number | null;
  received: number | null;
  /** Received split as in the report: Receipt, Transfers, Adjustments (null when not kept). */
  receipt: number | null;
  transfers: number | null;
  adjustments: number | null;
  sales: number | null;
  wastage: number | null;
  vistaClosing: number | null;
  /** Staff closing count (sheet's sections added); null until closing is submitted or when not counted. */
  physical: number | null;
  /** Physical − Vista closing; null without a physical count or a Vista closing. */
  variance: number | null;
  /** "Not in Vista report", written in the sheet's Remarks (N). */
  remark: string | null;
  /** Every section has counted, but nobody counted this product while Vista has stock. */
  notCounted: boolean;
  /** The closing guide's checks that failed for this product at upload. */
  flags: string[];
};

/**
 * One row per sheet product: the uploaded Vista figures (null without an upload) and
 * the physical closing. Variance = Physical − Vista Closing, exact.
 */
export function stockRows(sheet: FilledVistaSheet, figures: StoredFigures[] | null): StockRow[] {
  const byKey = new Map((figures ?? []).map((f) => [vistaKey(f.name), f]));
  return sheet.rows.map((row) => {
    const f = figures ? byKey.get(vistaKey(row.name)) : undefined;
    const inReport = f ? (f.inReport ?? f.vistaClosing !== null) : false;
    const vistaClosing = inReport ? (f!.vistaClosing ?? null) : null;
    const physical = row.physicalClosing;
    return {
      slNo: row.slNo,
      group: row.group,
      name: row.name,
      inReport,
      opening: inReport ? (f!.opening ?? null) : null,
      received: inReport ? (f!.received ?? null) : null,
      receipt: inReport ? (f!.receipt ?? null) : null,
      transfers: inReport ? (f!.transfers ?? null) : null,
      adjustments: inReport ? (f!.adjustments ?? null) : null,
      sales: inReport ? (f!.sales ?? null) : null,
      wastage: inReport ? (f!.wastage ?? null) : null,
      vistaClosing,
      physical,
      variance:
        physical === null || !inReport || vistaClosing === null
          ? null
          : (toMilli(physical) - toMilli(vistaClosing)) / MILLI,
      remark: figures && !inReport ? "Not in Vista report" : null,
      notCounted: sheet.ready && physical === null && (vistaClosing ?? 0) !== 0,
      flags: inReport ? (f!.flags ?? []) : [],
    };
  });
}

/** Words of each sheet's Vista stock location. */
const LOCATION_WORDS: Record<UploadSheet, RegExp> = {
  gold: /GOLD/,
  "lobby-lounge": /LOBBY|LOUNGE/,
  kitchen: /KITCHEN/,
};

/**
 * The report's stock location names another sheet's location and not this one's. A
 * Kitchen location (even "Lobby Kitchen") is never the Lobby/Lounge report.
 */
export function wrongLocation(sheet: UploadSheet, location: string | null) {
  if (!location) return false;
  const loc = location.toUpperCase();
  if (sheet === "lobby-lounge" && LOCATION_WORDS.kitchen.test(loc)) return true;
  return !LOCATION_WORDS[sheet].test(loc) && Object.values(LOCATION_WORDS).some((words) => words.test(loc));
}
