import "server-only";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { cache } from "react";
import { db } from "@kg/db";
import { appSettings, products, sectionProducts } from "@kg/db/schema";
import { type CountShift, SHIFT_LABEL } from "@/lib/count-shift";
import { dataTables } from "@kg/core/test-mode";
import { getSections } from "@/lib/data/sections";
import { getEntriesWithItems } from "@/lib/data/stock";
import { getBusinessDate } from "@kg/core/dates";
import {
  type CommonChange,
  commonOn,
  type ModeChange,
  modeOn,
  OPERATION_MODE_KEY,
  type OperationMode,
  openingShifts,
  openingSource,
  planKeys,
  planModes,
  planOpeningShifts,
  planPeriodsUsingOpening,
  productMode,
  readCommonHistory,
  readModeHistory,
  SHIFT_PRODUCTS_KEY,
  type StockPlan,
} from "@/lib/operation-mode";
import { carriedFrom, combineCarried, type OpeningSet, readOpeningFigures, sectionOpening, type SheetOpening, sheetOpening } from "@/lib/physical-opening";
import type { VistaPeriod } from "@/lib/vista-period";
import { vistaKey } from "@/lib/vista-products";
import { catalogKeys } from "@/lib/catalog";
import { getCatalog } from "@/lib/data/catalog";
import type { UploadSheet } from "@/lib/vista-sheet";

/** The sections of each location's sheet (as the Stock Closing adds them). */
const OPENING_LOCATIONS: { key: UploadSheet; slugs: string[] }[] = [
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

export type ShiftProductsSetting = {
  /** Today's products common to both shifts (vistaKey, in sheet order). */
  common: string[];
  /** The business date today's split applies from (null: never set, every product separate). */
  from: string | null;
  history: CommonChange[];
  since: string | null;
  byName: string | null;
};

/** Operation 2's split (Physical opening → Shift products), with every change by date. Read once per request. */
export const getShiftProducts = cache(async (): Promise<ShiftProductsSetting> => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, SHIFT_PRODUCTS_KEY));
  const v = (row?.value ?? {}) as { since?: unknown; byName?: unknown };
  const history = readCommonHistory(row?.value, null);
  const today = getBusinessDate();
  const common = commonOn(history, today);
  const current = [...history].reverse().find((c) => c.from <= today) ?? null;
  return {
    common: catalogKeys(await getCatalog()).filter((k) => common.has(k)),
    from: current?.from ?? null,
    history,
    since: typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null,
    byName: typeof v.byName === "string" ? v.byName : null,
  };
});

/** How stock moves on a business date: its operation and, for Operation 2, the products common to both shifts. */
export async function getStockPlan(date: string): Promise<StockPlan> {
  const [operation, split, catalog] = await Promise.all([getOperationMode(), getShiftProducts(), getCatalog()]);
  return { mode: modeOn(operation.history, date), common: commonOn(split.history, date), keys: catalogKeys(catalog) };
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
  const onSheet = new Set(catalogKeys(await getCatalog()));
  const rows = await db.select({ id: products.id, name: products.productName }).from(products);
  return new Map(rows.filter((r) => onSheet.has(vistaKey(r.name))).map((r) => [r.id, r.name]));
}

const ddmmyyyy = (iso: string) => iso.split("-").reverse().join("-");

/**
 * Each section's opening for a date and shift: the saved one, else carried forward from
 * the closing count(s) it follows, by `${sectionId}:${shift}`. Operation 2 with common and
 * separate products carries each product from the count of the way it moves.
 */
async function openingSets(date: string, shifts: CountShift[], plan: StockPlan, sectionIds: string[]) {
  const modes = planModes(plan);
  // For each shift: the closing count(s) it carries forward from (another date and shift), one per way products move.
  const sources = shifts.map((shift) => ({
    shift,
    parts: modes.map((mode) => {
      const src = openingSource(mode, date, shift);
      const label = `${SHIFT_LABEL[src.shift]} closing, ${ddmmyyyy(src.date)}`;
      return {
        mode,
        fromDate: src.date,
        fromShift: src.shift,
        label: modes.length > 1 ? `${label} (${mode === "shift" ? "common" : "separate"} products)` : label,
      };
    }),
  }));
  const from = sources.flatMap((s) => s.parts).reduce((a, p) => (p.fromDate < a ? p.fromDate : a), date);
  const [saved, entries, productNames] = await Promise.all([getSavedOpenings(date), getEntriesWithItems(from, date, sectionIds), sheetProductNames()]);
  const modeOf = (id: string): OperationMode | null => {
    const name = productNames.get(id);
    return name === undefined ? null : productMode(plan, vistaKey(name));
  };
  const carriedOf = (sectionId: string, source: (typeof sources)[number]) =>
    combineCarried(
      source.parts.map((p) => {
        const entry = entries.find((e) => e.sectionId === sectionId && e.businessDate === p.fromDate && e.shift === p.fromShift);
        return { mode: p.mode, figures: carriedFrom(entry), by: entry?.closingStaffName ?? null, at: entry?.closingSubmittedAt ?? null, label: p.label };
      }),
      modeOf,
    );
  const sets = new Map<string, OpeningSet | null>();
  for (const src of sources)
    for (const id of sectionIds) sets.set(`${id}:${src.shift}`, sectionOpening(saved.get(`${id}:${src.shift}`) ?? null, carriedOf(id, src)));
  return { sets, saved, sources, carriedOf, productNames };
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

/**
 * Each location sheet's physical opening for a period (the stock plan decides the shifts,
 * per product, and what carries forward).
 */
export async function getPeriodOpenings(date: string, period: VistaPeriod, plan: StockPlan): Promise<Map<UploadSheet, LocationOpening>> {
  const shifts = planOpeningShifts(plan, period);
  const sections = (await getSections()).filter((s) => s.countsStock && OPENING_SLUGS.includes(s.slug));
  const ids = sections.map((s) => s.id);
  const [{ sets, productNames }, holds] = await Promise.all([openingSets(date, shifts, plan, ids), heldProducts(ids)]);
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
          shiftsOf: (key) => openingShifts(productMode(plan, key), period),
        }),
      },
    ]),
  );
}

/** A section and shift's opening is fixed once a closing sheet that uses it is locked. */
async function lockedOpeningSheets(date: string, plan: StockPlan): Promise<Set<string>> {
  const { closingSheets } = await dataTables();
  const rows = await db
    .select({ sheet: closingSheets.sheet, period: closingSheets.period })
    .from(closingSheets)
    .where(and(eq(closingSheets.businessDate, date), isNotNull(closingSheets.lockedAt)));
  const out = new Set<string>();
  for (const shift of ["MORNING", "EVENING"] as const)
    for (const r of rows) if (planPeriodsUsingOpening(plan, shift).includes(r.period as VistaPeriod)) out.add(`${r.sheet}:${shift}`);
  return out;
}

export type OpeningProduct = {
  id: string;
  name: string;
  unit: string;
  /** Operation 2 with both kinds: common to both shifts, or separate per shift (else null). */
  split: "common" | "separate" | null;
};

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
  /** Closing counts it carries some products from that are not submitted yet (those products stay blank). */
  pending: string[];
  /** A sheet that uses this opening is locked: it can no longer change. */
  locked: boolean;
  /** Last change made to the record (for the save check). */
  version: string | null;
};

/**
 * The physical opening screen of a date: every section (Gold, Lobby, Lounge, Kitchen) and
 * shift, with the products the section holds that are on the Stock Closing Sheet (in the
 * section's order), what was saved, and what carries forward.
 */
export async function getOpeningScreen(date: string): Promise<{ plan: StockPlan; cards: OpeningCard[] }> {
  const plan = await getStockPlan(date);
  const sections = (await getSections()).filter((s) => s.isActive && s.countsStock && OPENING_SLUGS.includes(s.slug));
  const ids = sections.map((s) => s.id);
  const onSheet = new Set(planKeys(plan));
  const [{ saved, sources, carriedOf }, assigned, locked] = await Promise.all([
    openingSets(date, ["MORNING", "EVENING"], plan, ids),
    ids.length
      ? db
          .select({ sectionId: sectionProducts.sectionId, id: products.id, name: products.productName, unit: products.unit })
          .from(sectionProducts)
          .innerJoin(products, eq(products.id, sectionProducts.productId))
          .where(and(inArray(sectionProducts.sectionId, ids), eq(sectionProducts.isActive, true), eq(products.isActive, true)))
          .orderBy(asc(sectionProducts.displayOrder), asc(products.productName))
      : Promise.resolve([]),
    lockedOpeningSheets(date, plan),
  ]);
  // Each product is tagged Common or Separate only while the plan has both kinds (else the operation says it all).
  const mixed = planModes(plan).length > 1;
  const cards: OpeningCard[] = [];
  for (const shift of ["MORNING", "EVENING"] as const) {
    const src = sources.find((x) => x.shift === shift)!;
    for (const s of sections) {
      const mine = saved.get(`${s.id}:${shift}`) ?? null;
      const carried = carriedOf(s.id, src);
      const readyLabels = src.parts.map((p) => p.label).filter((l) => !carried.pending.includes(l));
      cards.push({
        sectionId: s.id,
        section: s.name,
        slug: s.slug,
        shift,
        products: assigned
          .filter((p) => p.sectionId === s.id && onSheet.has(vistaKey(p.name)))
          .map(({ id, name, unit }) => ({
            id,
            name,
            unit,
            split: mixed ? (plan.common.has(vistaKey(name)) ? "common" : "separate") : null,
          })),
        saved: mine ? { figures: Object.fromEntries(mine.figures), by: mine.by, at: mine.at } : null,
        carried: carried.figures ? { figures: Object.fromEntries(carried.figures), label: readyLabels.join(" and "), by: carried.by } : null,
        carriedFrom: src.parts.map((p) => p.label).join(" and "),
        pending: carried.figures ? carried.pending : [],
        locked: locked.has(`${locationOf(s.slug)}:${shift}`),
        version: mine ? mine.at.toISOString() : null,
      });
    }
  }
  return { plan, cards };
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
