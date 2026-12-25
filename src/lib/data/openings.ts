import "server-only";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { appSettings, products, sectionProducts } from "@/db/schema";
import { type CountShift, SHIFT_LABEL } from "@/lib/count-shift";
import { dataTables } from "@/lib/data/mode";
import { getSections } from "@/lib/data/sections";
import { getEntriesWithItems } from "@/lib/data/stock";
import { getBusinessDate } from "@/lib/dates";
import {
  type ModeChange,
  modeOn,
  OPERATION_MODE_KEY,
  type OperationMode,
  openingShifts,
  openingSource,
  periodsUsingOpening,
  readModeHistory,
} from "@/lib/operation-mode";
import {
  carriedFrom,
  type OpeningSet,
  readOpeningFigures,
  sectionOpening,
  type SheetOpening,
  sheetOpening,
} from "@/lib/physical-opening";
import type { VistaPeriod } from "@/lib/vista-period";
import { VISTA_PRODUCTS, vistaKey } from "@/lib/vista-products";
import type { UploadSheet } from "@/lib/vista-sheet";

/** The sections of each location's sheet (as the Stock Closing adds them). */
export const OPENING_LOCATIONS: { key: UploadSheet; slugs: string[] }[] = [
  { key: "gold", slugs: ["gold"] },
  { key: "lobby-lounge", slugs: ["lobby", "lounge"] },
  { key: "kitchen", slugs: ["kitchen"] },
];
/** The sections whose physical opening is entered, in this order. */
export const OPENING_SLUGS = OPENING_LOCATIONS.flatMap((l) => l.slugs);
export const locationOf = (slug: string): UploadSheet | null => OPENING_LOCATIONS.find((l) => l.slugs.includes(slug))?.key ?? null;

export type OperationModeSetting = {
  /** Today's mode. */
  mode: OperationMode;
  /** The business date today's mode applies from (null: never changed). */
  from: string | null;
  history: ModeChange[];
  since: string | null;
  byName: string | null;
};

/** Admin → Settings → Stock operation (shift-wise unless set), with every change by date. Read once per request. */
export const getOperationMode = cache(async (): Promise<OperationModeSetting> => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, OPERATION_MODE_KEY));
  const v = (row?.value ?? {}) as { since?: unknown; byName?: unknown };
  const history = readModeHistory(row?.value);
  const today = getBusinessDate();
  const current = [...history].reverse().find((c) => c.from <= today) ?? null;
  return {
    mode: modeOn(history, today),
    from: current && current.from !== "0001-01-01" ? current.from : null,
    history,
    since: typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null,
    byName: typeof v.byName === "string" ? v.byName : null,
  };
});

/** The mode a business date follows (a switch applies from its date on, never to earlier days). */
export async function getModeOn(date: string): Promise<OperationMode> {
  return modeOn((await getOperationMode()).history, date);
}

type SavedOpening = { figures: Map<string, number>; by: string | null; at: Date };

/** The saved physical openings of a date, by `${sectionId}:${shift}`. */
async function getSavedOpenings(date: string): Promise<Map<string, SavedOpening>> {
  const { physicalOpenings } = await dataTables();
  const rows = await db
    .select({
      sectionId: physicalOpenings.sectionId,
      shift: physicalOpenings.shift,
      figures: physicalOpenings.figures,
      by: physicalOpenings.enteredByName,
      at: physicalOpenings.updatedAt,
    })
    .from(physicalOpenings)
    .where(eq(physicalOpenings.businessDate, date));
  return new Map(rows.map((r) => [`${r.sectionId}:${r.shift}`, { figures: readOpeningFigures(r.figures), by: r.by, at: r.at }]));
}

/** Product id → name, for products whose name is on the Stock Closing Sheet. */
async function sheetProductNames(): Promise<Map<string, string>> {
  const onSheet = new Set(VISTA_PRODUCTS.map(vistaKey));
  const rows = await db.select({ id: products.id, name: products.productName }).from(products);
  return new Map(rows.filter((r) => onSheet.has(vistaKey(r.name))).map((r) => [r.id, r.name]));
}

/**
 * Each section's opening for a date and shift: the saved one, else carried forward from
 * the closing count it follows (operation mode), by `${sectionId}:${shift}`.
 */
async function openingSets(date: string, shifts: CountShift[], mode: OperationMode, sectionIds: string[]) {
  // For each shift: the closing it carries forward from (another date and shift).
  const sources = shifts.map((shift) => {
    const src = openingSource(mode, date, shift);
    return { shift, fromDate: src.date, fromShift: src.shift };
  });
  const from = sources.reduce((a, s) => (s.fromDate < a ? s.fromDate : a), date);
  const [saved, entries] = await Promise.all([getSavedOpenings(date), getEntriesWithItems(from, date, sectionIds)]);
  const sets = new Map<string, OpeningSet | null>();
  for (const src of sources) {
    for (const id of sectionIds) {
      const entry = entries.find((e) => e.sectionId === id && e.businessDate === src.fromDate && e.shift === src.fromShift);
      sets.set(
        `${id}:${src.shift}`,
        sectionOpening(saved.get(`${id}:${src.shift}`) ?? null, {
          figures: carriedFrom(entry),
          by: entry?.closingStaffName ?? null,
          at: entry?.closingSubmittedAt ?? null,
        }),
      );
    }
  }
  return { sets, saved, entries, sources };
}

export type LocationOpening = SheetOpening & { key: UploadSheet; shifts: CountShift[] };

/** The Stock Closing products each section holds (active assignments), by vistaKey. */
async function heldProducts(sectionIds: string[]): Promise<Map<string, Set<string>>> {
  if (sectionIds.length === 0) return new Map();
  const rows = await db
    .select({ sectionId: sectionProducts.sectionId, name: products.productName })
    .from(sectionProducts)
    .innerJoin(products, eq(products.id, sectionProducts.productId))
    .where(and(inArray(sectionProducts.sectionId, sectionIds), eq(sectionProducts.isActive, true)));
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.sectionId, (out.get(r.sectionId) ?? new Set()).add(vistaKey(r.name)));
  return out;
}

/** Each location sheet's physical opening for a period (operation mode decides the shifts and what carries forward). */
export async function getPeriodOpenings(date: string, period: VistaPeriod, mode: OperationMode): Promise<Map<UploadSheet, LocationOpening>> {
  const shifts = openingShifts(mode, period);
  const sections = (await getSections()).filter((s) => OPENING_SLUGS.includes(s.slug));
  const ids = sections.map((s) => s.id);
  const [{ sets }, productNames, holds] = await Promise.all([openingSets(date, shifts, mode, ids), sheetProductNames(), heldProducts(ids)]);
  return new Map(
    OPENING_LOCATIONS.map((loc) => [
      loc.key,
      {
        key: loc.key,
        shifts,
        ...sheetOpening({
          sections: loc.slugs.flatMap((slug) => sections.filter((s) => s.slug === slug)),
          shifts,
          sets,
          productNames,
          holds,
        }),
      },
    ]),
  );
}

/** A section and shift's opening is fixed once a closing sheet that uses it is locked. */
export async function lockedOpeningSheets(date: string, mode: OperationMode): Promise<Set<string>> {
  const { closingSheets } = await dataTables();
  const rows = await db
    .select({ sheet: closingSheets.sheet, period: closingSheets.period })
    .from(closingSheets)
    .where(and(eq(closingSheets.businessDate, date), isNotNull(closingSheets.lockedAt)));
  const out = new Set<string>();
  for (const shift of ["MORNING", "EVENING"] as const)
    for (const r of rows) if (periodsUsingOpening(mode, shift).includes(r.period as VistaPeriod)) out.add(`${r.sheet}:${shift}`);
  return out;
}

export type OpeningProduct = { id: string; name: string; unit: string };

export type OpeningCard = {
  sectionId: string;
  section: string;
  slug: string;
  shift: CountShift;
  products: OpeningProduct[];
  /** Saved by the store or the admin (null: not saved). */
  saved: { figures: Record<string, number>; by: string | null; at: Date } | null;
  /** Carried forward from this closing count (null while it is not submitted). */
  carried: { figures: Record<string, number>; label: string; by: string | null } | null;
  /** Where it would be carried from, e.g. "Morning shift closing, 25-12-2026". */
  carriedFrom: string;
  /** A sheet that uses this opening is locked: it can no longer change. */
  locked: boolean;
  /** Last change made to the record (for the save check). */
  version: string | null;
};

const ddmmyyyy = (iso: string) => iso.split("-").reverse().join("-");

/**
 * The physical opening screen of a date: every section (Gold, Lobby, Lounge, Kitchen) and
 * shift, with the products the section holds that are on the Stock Closing Sheet (in the
 * section's order), what was saved, and what carries forward.
 */
export async function getOpeningScreen(date: string): Promise<{ mode: OperationMode; cards: OpeningCard[] }> {
  const mode = await getModeOn(date);
  const sections = (await getSections()).filter((s) => s.isActive && OPENING_SLUGS.includes(s.slug));
  const ids = sections.map((s) => s.id);
  const onSheet = new Set(VISTA_PRODUCTS.map(vistaKey));
  const [{ saved, entries, sources }, assigned, locked] = await Promise.all([
    openingSets(date, ["MORNING", "EVENING"], mode, ids),
    ids.length
      ? db
          .select({ sectionId: sectionProducts.sectionId, id: products.id, name: products.productName, unit: products.unit })
          .from(sectionProducts)
          .innerJoin(products, eq(products.id, sectionProducts.productId))
          .where(and(inArray(sectionProducts.sectionId, ids), eq(sectionProducts.isActive, true), eq(products.isActive, true)))
          .orderBy(asc(sectionProducts.displayOrder), asc(products.productName))
      : Promise.resolve([]),
    lockedOpeningSheets(date, mode),
  ]);
  const cards: OpeningCard[] = [];
  for (const shift of ["MORNING", "EVENING"] as const) {
    const src = sources.find((x) => x.shift === shift)!;
    const fromLabel = `${SHIFT_LABEL[src.fromShift]} closing, ${ddmmyyyy(src.fromDate)}`;
    for (const s of sections) {
      const mine = saved.get(`${s.id}:${shift}`) ?? null;
      const entry = entries.find((e) => e.sectionId === s.id && e.businessDate === src.fromDate && e.shift === src.fromShift);
      const carried = carriedFrom(entry);
      cards.push({
        sectionId: s.id,
        section: s.name,
        slug: s.slug,
        shift,
        products: assigned.filter((p) => p.sectionId === s.id && onSheet.has(vistaKey(p.name))).map(({ id, name, unit }) => ({ id, name, unit })),
        saved: mine ? { figures: Object.fromEntries(mine.figures), by: mine.by, at: mine.at } : null,
        carried: carried ? { figures: Object.fromEntries(carried), label: fromLabel, by: entry?.closingStaffName ?? null } : null,
        carriedFrom: fromLabel,
        locked: locked.has(`${locationOf(s.slug)}:${shift}`),
        version: mine ? mine.at.toISOString() : null,
      });
    }
  }
  return { mode, cards };
}

/** For the lock stamp: the date's saved openings (any change shows). */
export async function openingsStamp(date: string): Promise<string[]> {
  const { physicalOpenings } = await dataTables();
  const rows = await db
    .select({ sectionId: physicalOpenings.sectionId, shift: physicalOpenings.shift, at: physicalOpenings.updatedAt })
    .from(physicalOpenings)
    .where(eq(physicalOpenings.businessDate, date));
  return rows.map((r) => `${r.sectionId}:${r.shift}@${r.at.toISOString()}`).sort();
}
