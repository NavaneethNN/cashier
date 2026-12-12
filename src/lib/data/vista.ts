import "server-only";
import { db } from "@/db";
import { dataTables } from "@/lib/data/mode";
import { eq } from "drizzle-orm";
import { products, users } from "@/db/schema";
import { type DayStatus, dayStatus } from "@/lib/constants";
import { getSections } from "@/lib/data/sections";
import { getMovementsForDate } from "@/lib/data/movements";
import { getEntriesWithItems } from "@/lib/data/stock";
import {
  combineFigures,
  PERIOD_SLUGS,
  type ReceiptDiff,
  type StaffMovements,
  receiptCheck,
  sumMovements,
  type PeriodInfo,
  VISTA_PERIODS,
  type VistaPeriod,
} from "@/lib/vista-period";
import { VISTA_PRODUCTS, vistaKey } from "@/lib/vista-products";
import {
  type FilledVistaSheet,
  fillVistaSheet,
  type StockRow,
  stockRows,
  type StoredFigures,
  UPLOAD_SHEETS,
} from "@/lib/vista-sheet";

export type UploadSheet = (typeof UPLOAD_SHEETS)[number];

/** Product id → name, for products whose name is on the Stock Closing Sheet. */
async function vistaProductNames(): Promise<Map<string, string>> {
  const onSheet = new Set(VISTA_PRODUCTS.map(vistaKey));
  const rows = await db
    .select({ id: products.id, name: products.productName })
    .from(products);
  return new Map(
    rows
      .filter((r) => onSheet.has(vistaKey(r.name)))
      .map((r) => [r.id, r.name]),
  );
}

export type VistaUploadInfo = {
  sheet: UploadSheet;
  period: VistaPeriod;
  fileName: string;
  uploadedAt: Date;
  uploadedBy: string | null;
  rows: StoredFigures[];
};

/** One location's Stock Closing Sheet in a period: its own Vista report and counts. */
export type LocationSheet = {
  key: UploadSheet;
  /** "Gold" or "Lobby" (Lobby + Lounge counted together). */
  title: string;
  sheet: FilledVistaSheet;
  upload: VistaUploadInfo | null;
  rows: StockRow[];
  /** Staff Receipt & Rejection vs Vista's Received and Wastage: products that differ (with an upload). */
  receiptDiffs: ReceiptDiff[];
  /** Staff of these sections entered Receipt & Rejection for the period. */
  receiptsEntered: number;
  /** The staff's Receipt & Rejection totals, by vistaKey. */
  staff: StaffMovements;
};

export type PeriodSheet = {
  period: PeriodInfo;
  /** Physical closing of Gold + Lobby + Lounge (the period's shift), added together. */
  sheet: FilledVistaSheet;
  /** The uploaded Vista reports of the period. */
  uploads: Record<UploadSheet, VistaUploadInfo | null>;
  /** Both Vista reports are uploaded. */
  vistaReady: boolean;
  /** Overall: both reports added, with the physical closing; Vista columns blank until both are uploaded. */
  rows: StockRow[];
  /** Per location: Gold, and Lobby (Lobby + Lounge). */
  locations: LocationSheet[];
  /** Staff receipts and rejections of the sheet's sections, for the period's shifts. */
  receipts: { name: string; slug: string; products: number; by: string | null }[];
  /** Count status of every section for the period's shift (Kitchen included). */
  sections: { name: string; slug: string; status: DayStatus }[];
};

const LOCATIONS: { key: UploadSheet; title: string; slugs: string[] }[] = [
  { key: "gold", title: "Gold", slugs: ["gold"] },
  { key: "lobby-lounge", title: "Lobby", slugs: ["lobby", "lounge"] },
];

/**
 * The day's Stock Closing Sheets: Morning shift, Evening shift and Full day. Each has a
 * sheet per location (its Vista report against its counts) and an overall sheet adding
 * the Gold and Lobby + Lounge reports and the Gold, Lobby and Lounge counts of its
 * shift. Opening, Received, Wastage, Sales and Vista Closing come from Vista; the staff's
 * Receipt & Rejection are checked against Received and Wastage. Uses the counts as they are now.
 */
export async function getPeriodSheets(
  date: string,
  periods: VistaPeriod[] = VISTA_PERIODS.map((p) => p.key),
): Promise<PeriodSheet[]> {
  const [sections, entries, productNames, uploads, movements] = await Promise.all([
    getSections(),
    getEntriesWithItems(date, date),
    vistaProductNames(),
    getVistaUploads(date),
    getMovementsForDate(date),
  ]);
  const sheetSections = PERIOD_SLUGS.map((slug) => sections.find((s) => s.slug === slug)).filter(
    (s): s is (typeof sections)[number] => Boolean(s),
  );
  const idsOf = (slugs: string[]) => sections.filter((s) => slugs.includes(s.slug)).map((s) => s.id);
  const active = sections.filter((s) => s.isActive);
  return periods.map((key) => {
    const period = VISTA_PERIODS.find((p) => p.key === key)!;
    const shiftEntries = entries.filter((e) => e.shift === period.shift);
    const periodMovements = movements.filter((m) => period.movementShifts.includes(m.shift));
    const sheet = fillVistaSheet({
      key: "gold",
      slugs: PERIOD_SLUGS,
      title: period.title,
      date,
      sections,
      entries: shiftEntries,
      productNames,
    });
    const gold = uploads.get(`${key}:gold`) ?? null;
    const lobby = uploads.get(`${key}:lobby-lounge`) ?? null;
    const vistaReady = Boolean(gold && lobby);
    const locations = LOCATIONS.map((loc): LocationSheet => {
      const upload = uploads.get(`${key}:${loc.key}`) ?? null;
      const locSheet = fillVistaSheet({ key: loc.key, title: loc.title, date, sections, entries: shiftEntries, productNames });
      const rows = stockRows(locSheet, upload?.rows ?? null);
      const ids = idsOf(loc.slugs);
      const staff = sumMovements({ movements, sectionIds: ids, shifts: period.movementShifts, productNames });
      return {
        key: loc.key,
        title: loc.title,
        sheet: locSheet,
        upload,
        rows,
        receiptDiffs: upload ? receiptCheck(rows, staff) : [],
        receiptsEntered: periodMovements.filter((m) => ids.includes(m.sectionId)).length,
        staff,
      };
    });
    return {
      period,
      sheet,
      uploads: { gold, "lobby-lounge": lobby },
      vistaReady,
      rows: stockRows(sheet, vistaReady ? combineFigures([gold!.rows, lobby!.rows], ["Gold", "Lobby"]) : null),
      locations,
      receipts: sheetSections.map((s) => {
        const mine = periodMovements.filter((m) => m.sectionId === s.id);
        const last = mine.reduce<(typeof mine)[number] | null>((a, m) => (!a || m.updatedAt > a.updatedAt ? m : a), null);
        return { name: s.name, slug: s.slug, products: mine.length, by: last?.enteredBy ?? null };
      }),
      sections: active.map((s) => ({
        name: s.name,
        slug: s.slug,
        status: dayStatus(shiftEntries.find((e) => e.sectionId === s.id)),
      })),
    };
  });
}

/** Saves (or replaces) the figures of an uploaded Vista report for a period. */
export async function saveVistaUpload(opts: {
  date: string;
  sheet: UploadSheet;
  period: VistaPeriod;
  fileName: string;
  rows: StoredFigures[];
  userId: string;
}): Promise<void> {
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
  await db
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
