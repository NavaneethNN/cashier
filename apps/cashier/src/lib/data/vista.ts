import "server-only";
import { db, type Tx } from "@kg/db";
import { dataTables } from "@kg/core/test-mode";
import { and, eq, inArray } from "drizzle-orm";
import { products, sectionProducts, sections as sectionsTable, users } from "@kg/db/schema";
import { type DayStatus, dayStatus } from "@/lib/constants";
import { getSections } from "@/lib/data/sections";
import { getMovementsForDate } from "@/lib/data/movements";
import { getEntriesWithItems } from "@/lib/data/stock";
import {
  combineFigures,
  kitchenFromLobby,
  type StaffMovements,
  splitReport,
  sumMovements,
  type PeriodInfo,
  VISTA_PERIODS,
  type VistaPeriod,
} from "@/lib/vista-period";
import { vistaKey } from "@/lib/vista-products";
import { type Catalog } from "@/lib/catalog";
import { getCatalog } from "@/lib/data/catalog";
import { closingShifts, planClosingShifts, productMode, SHIFT_WISE, type StockPlan } from "@/lib/operation-mode";
import { mergeShiftEntries } from "@/lib/physical-opening";
import {
  type FilledVistaSheet,
  fillVistaSheet,
  type StockRow,
  stockRows,
  type StoredFigures,
  type UploadSheet,
} from "@/lib/vista-sheet";

export type { UploadSheet } from "@/lib/vista-sheet";

/** Product id → name, for the Stock Closing products (`names`: the catalog's, by name). */
async function vistaProductNames(names: readonly string[]): Promise<Map<string, string>> {
  const onSheet = new Set(names.map(vistaKey));
  const rows = await db
    .select({ id: products.id, name: products.productName })
    .from(products);
  return new Map(
    rows
      .filter((r) => onSheet.has(vistaKey(r.name)))
      .map((r) => [r.id, r.name]),
  );
}

/**
 * The Kitchen's own products (by vistaKey): ticked for the Kitchen and not for Lobby or
 * Lounge. Their figures in the Lobby report go on the Kitchen sheet.
 */
async function kitchenOnlyProducts(): Promise<Set<string>> {
  const rows = await db
    .select({ slug: sectionsTable.slug, name: products.productName })
    .from(sectionProducts)
    .innerJoin(sectionsTable, eq(sectionsTable.id, sectionProducts.sectionId))
    .innerJoin(products, eq(products.id, sectionProducts.productId))
    .where(and(eq(sectionProducts.isActive, true), inArray(sectionsTable.slug, ["kitchen", "lobby", "lounge"])));
  const lobby = new Set(rows.filter((r) => r.slug !== "kitchen").map((r) => vistaKey(r.name)));
  return new Set(rows.filter((r) => r.slug === "kitchen" && !lobby.has(vistaKey(r.name))).map((r) => vistaKey(r.name)));
}

export type VistaUploadInfo = {
  sheet: UploadSheet;
  period: VistaPeriod;
  fileName: string;
  uploadedAt: Date;
  uploadedBy: string | null;
  rows: StoredFigures[];
};

/** One location's Stock Closing Sheet in a period: its Vista figures and counts. */
export type LocationSheet = {
  key: UploadSheet;
  /** "Gold", "Lobby" (Lobby + Lounge counted together) or "Kitchen". */
  title: string;
  sheet: FilledVistaSheet;
  /** The location's own uploaded report (the Kitchen's is optional). */
  upload: VistaUploadInfo | null;
  /** The Vista columns are filled: its report is in (Kitchen: its own report or the Lobby report). */
  vistaIn: boolean;
  /** The report still needed before the sheet can be locked ("Gold", "Lobby"), or null. */
  missingReport: string | null;
  /**
   * Kitchen: the products whose figures come from the Lobby report. Lobby: the products
   * of its report shown on the Kitchen sheet instead. Empty for Gold.
   */
  lobbyKitchen: string[];
  rows: StockRow[];
  /** Staff of these sections entered Receipt & Rejection for the period. */
  receiptsEntered: number;
  /** The staff's Receipt & Rejection totals, by vistaKey. */
  staff: StaffMovements;
};

export type PeriodSheet = {
  period: PeriodInfo;
  /** Gold, Lobby (Lobby + Lounge) and Kitchen. */
  locations: LocationSheet[];
  /** Count status of every active section for the period's shift, and its count (null if none yet). */
  sections: { name: string; slug: string; status: DayStatus; entryId: string | null }[];
};

/** Locked sheets of the period that settle which Lobby report figures are on the Kitchen sheet. */
export type KitchenSplitLocks = {
  lobby: { rows: { name: string; inReport: boolean }[] } | null;
  kitchen: { fromLobby?: string[] } | null;
};

const LOCATIONS: { key: UploadSheet; title: string; slugs: string[] }[] = [
  { key: "gold", title: "Gold", slugs: ["gold"] },
  { key: "lobby-lounge", title: "Lobby", slugs: ["lobby", "lounge"] },
  { key: "kitchen", title: "Kitchen", slugs: ["kitchen"] },
];

/** In a sheet's Remarks: a Lobby report product shown on the Kitchen sheet instead. */
export const ON_KITCHEN_SHEET = "On the Kitchen sheet";

/**
 * A period's Stock Closing Sheets (Morning shift, Evening shift or Full day), one per
 * location: Gold (its report and counts), Lobby (its report and the Lobby + Lounge
 * counts) and Kitchen (its own report, when there is one, plus the Lobby report's
 * figures for the Kitchen's products, against the Kitchen counts). Opening, Received,
 * Wastage, Sales and Vista Closing come from Vista; the staff's Receipt & Rejection are
 * checked against Received and Wastage. Uses the counts as they are now. `locks`: the
 * period's locked Lobby and Kitchen sheets (see kitchenFromLobby).
 */
export async function getPeriodSheet(
  date: string,
  key: VistaPeriod,
  locks: KitchenSplitLocks | Promise<KitchenSplitLocks>,
  plan: StockPlan = SHIFT_WISE,
  catalogIn?: Catalog,
): Promise<PeriodSheet> {
  const catalog = catalogIn ?? (await getCatalog());
  const [sections, entries, productNames, uploads, movements, kitchenOnly, locked] = await Promise.all([
    getSections(),
    getEntriesWithItems(date, date),
    vistaProductNames(catalog.products),
    getVistaUploads(date),
    getMovementsForDate(date),
    kitchenOnlyProducts(),
    locks,
  ]);
  const idsOf = (slugs: string[]) => sections.filter((s) => slugs.includes(s.slug)).map((s) => s.id);
  const period = VISTA_PERIODS.find((p) => p.key === key)!;
  const shiftEntries = entries.filter((e) => e.shift === period.shift);
  // The physical closing: the period's shift, or (Operation 2's full day) both shifts' counts, each product
  // from its own shifts (a common product the Evening's, a separate one both stocks added).
  const closing = planClosingShifts(plan, key);
  const closingEntries =
    closing.length === 1
      ? entries.filter((e) => e.shift === closing[0])
      : mergeShiftEntries(entries, closing, (item) => closingShifts(productMode(plan, vistaKey(productNames.get(item.productId) ?? item.productName)), key));
  const periodMovements = movements.filter((m) => period.movementShifts.includes(m.shift));
  const upload = (sheet: UploadSheet) => uploads.get(`${key}:${sheet}`) ?? null;

  // The Lobby report's figures for the Kitchen's products go on the Kitchen sheet.
  const lobbyUpload = upload("lobby-lounge");
  const kitchenUpload = upload("kitchen");
  const toKitchen = kitchenFromLobby({
    lobbyReport: lobbyUpload?.rows ?? null,
    lobbyLocked: locked.lobby,
    kitchenLocked: locked.kitchen,
    kitchenOnly,
  });
  const split = lobbyUpload ? splitReport(lobbyUpload.rows, toKitchen) : null;
  const movedNames = catalog.products.filter((n) => toKitchen.has(vistaKey(n)));
  const figures: Record<UploadSheet, StoredFigures[] | null> = {
    gold: upload("gold")?.rows ?? null,
    "lobby-lounge": split?.lobby ?? null,
    kitchen:
      kitchenUpload || split
        ? combineFigures([kitchenUpload?.rows ?? [], split?.kitchen ?? []], ["Kitchen", "Lobby"])
        : null,
  };

  const locations = LOCATIONS.map((loc): LocationSheet => {
    const own = upload(loc.key);
    const locSheet = fillVistaSheet({ key: loc.key, title: loc.title, date, sections, entries: closingEntries, productNames, catalog });
    let rows = stockRows(locSheet, figures[loc.key]);
    if (loc.key === "lobby-lounge")
      rows = rows.map((r) => (toKitchen.has(vistaKey(r.name)) && !r.inReport ? { ...r, remark: ON_KITCHEN_SHEET } : r));
    const ids = idsOf(loc.slugs);
    const kitchen = loc.key === "kitchen";
    return {
      key: loc.key,
      title: loc.title,
      sheet: locSheet,
      upload: own,
      vistaIn: figures[loc.key] !== null,
      missingReport: kitchen ? (lobbyUpload ? null : "Lobby") : own ? null : loc.title,
      lobbyKitchen: loc.key === "gold" ? [] : movedNames,
      rows,
      receiptsEntered: periodMovements.filter((m) => ids.includes(m.sectionId)).length,
      staff: sumMovements({ movements, sectionIds: ids, shifts: period.movementShifts, productNames }),
    };
  });
  return {
    period,
    locations,
    sections: sections
      .filter((s) => s.isActive && (s.countsStock || shiftEntries.some((e) => e.sectionId === s.id)))
      .map((s) => {
        const entry = shiftEntries.find((e) => e.sectionId === s.id);
        // Day-wise full day: submitted only once both shifts are (the merged count); the link opens the period's shift.
        const merged = closing.length > 1 ? closingEntries.find((e) => e.sectionId === s.id) : null;
        const status = merged && merged.status !== "COMPLETED" ? (entry ? "OPENING_COMPLETED" : "PENDING") : dayStatus(entry);
        return { name: s.name, slug: s.slug, status, entryId: entry?.id ?? null };
      }),
  };
}

export type VistaUploadInput = {
  date: string;
  sheet: UploadSheet;
  period: VistaPeriod;
  fileName: string;
  rows: StoredFigures[];
  userId: string;
};

/**
 * Saves (or replaces) the figures of an uploaded Vista report for a period. `executor`:
 * the transaction to save in (see saveVistaUploadUnlessLocked), else its own statement.
 */
export async function saveVistaUpload(opts: VistaUploadInput, executor: typeof db | Tx = db): Promise<void> {
  const { vistaUploads } = await dataTables();
  const values = {
    businessDate: opts.date,
    sheet: opts.sheet,
    period: opts.period,
    fileName: opts.fileName.slice(0, 255),
    rows: opts.rows,
    uploadedBy: opts.userId,
    uploadedAt: new Date(),
  };
  await executor
    .insert(vistaUploads)
    .values(values)
    .onConflictDoUpdate({
      target: [vistaUploads.businessDate, vistaUploads.sheet, vistaUploads.period],
      set: {
        fileName: values.fileName,
        rows: values.rows,
        uploadedBy: values.uploadedBy,
        uploadedAt: values.uploadedAt,
      },
    });
}

/** The Vista reports uploaded for a date, by `${period}:${sheet}`. */
export async function getVistaUploads(
  date: string,
): Promise<Map<string, VistaUploadInfo>> {
  const { vistaUploads } = await dataTables();
  const rows = await db
    .select({
      sheet: vistaUploads.sheet,
      period: vistaUploads.period,
      fileName: vistaUploads.fileName,
      uploadedAt: vistaUploads.uploadedAt,
      uploadedBy: users.fullName,
      rows: vistaUploads.rows,
    })
    .from(vistaUploads)
    .leftJoin(users, eq(users.id, vistaUploads.uploadedBy))
    .where(eq(vistaUploads.businessDate, date));
  return new Map(
    rows.map((r) => [
      `${r.period}:${r.sheet}`,
      { ...r, rows: r.rows as StoredFigures[] } as VistaUploadInfo,
    ]),
  );
}
