import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { type DayStatus } from "@/lib/constants";
import { dataTables } from "@/lib/data/mode";
import { getPeriodSheets, type UploadSheet } from "@/lib/data/vista";
import {
  type Adjustments,
  applyAdjustments,
  type ClosingRow,
  combineLocations,
  readAdjustments,
  readSnapshot,
  shownStaffFigures,
} from "@/lib/closing-sheet";
import { type PeriodInfo, receiptCheck, type ReceiptDiff, type VistaPeriod } from "@/lib/vista-period";
import { VISTA_PRODUCTS } from "@/lib/vista-products";
import { sheetLocation } from "@/lib/vista-sheet";

/** The sections counted into each location's sheet. */
export const LOCATION_SLUGS: Record<UploadSheet, string[]> = {
  gold: ["gold"],
  "lobby-lounge": ["lobby", "lounge"],
};

export type ClosingLock = { at: Date; by: string | null };

/** One location's Stock Closing sheet (Gold, or Lobby + Lounge) in a period. */
export type ClosingLocation = {
  key: UploadSheet;
  /** "Gold" or "Lobby" (Lobby and Lounge counted together). */
  title: string;
  /** Title location of the downloaded sheet, e.g. "LOBBY (Lounge not counted yet)". */
  location: string;
  rows: ClosingRow[];
  /** Every section of the sheet has submitted its closing. */
  ready: boolean;
  counted: string[];
  waitingFor: string[];
  /** Submitted but not closed, so staff can still edit. */
  notClosed: string[];
  staffNames: string[];
  sections: { name: string; slug: string; status: DayStatus; entryId: string | null }[];
  upload: { fileName: string; uploadedAt: Date; uploadedBy: string | null } | null;
  lock: ClosingLock | null;
  /** The adjustments saved for the sheet (also while locked, for reference). */
  adjustments: Adjustments;
  receiptDiffs: ReceiptDiff[];
  receiptsEntered: number;
};

export type ClosingPeriod = {
  period: PeriodInfo;
  locations: ClosingLocation[];
  overall: {
    rows: ClosingRow[];
    location: string;
    /** Both Vista reports are in (the overall sheet's Vista columns are filled). */
    withVista: boolean;
    ready: boolean;
    /** Both locations are locked. */
    locked: boolean;
    staffNames: string[];
  };
};

type SheetRecord = { adjustments: Adjustments; lock: ClosingLock | null; snapshot: unknown };

/** The saved closing work of a date and period, by location. */
async function getClosingRecords(date: string, period: VistaPeriod): Promise<Map<string, SheetRecord>> {
  const { closingSheets } = await dataTables();
  const rows = await db
    .select({
      sheet: closingSheets.sheet,
      adjustments: closingSheets.adjustments,
      lockedAt: closingSheets.lockedAt,
      lockedBy: users.fullName,
      snapshot: closingSheets.snapshot,
    })
    .from(closingSheets)
    .leftJoin(users, eq(users.id, closingSheets.lockedBy))
    .where(and(eq(closingSheets.businessDate, date), eq(closingSheets.period, period)));
  return new Map(
    rows.map((r) => [
      r.sheet,
      {
        adjustments: readAdjustments(r.adjustments),
        lock: r.lockedAt ? { at: r.lockedAt, by: r.lockedBy } : null,
        snapshot: r.snapshot,
      },
    ]),
  );
}

/**
 * A period's Stock Closing: each location's sheet with the admin's adjustments applied
 * (or, once locked, exactly as it was locked), and the overall sheet adding them.
 */
export async function getClosingPeriod(date: string, period: VistaPeriod): Promise<ClosingPeriod> {
  const [[p], records] = await Promise.all([getPeriodSheets(date, [period]), getClosingRecords(date, period)]);
  const locations = p.locations.map((loc): ClosingLocation => {
    const record = records.get(loc.key);
    const adjustments = record?.adjustments ?? {};
    const snapshot = record?.lock ? readSnapshot(record.snapshot, VISTA_PRODUCTS.length) : null;
    const live = applyAdjustments(loc.rows, adjustments, loc.sheet.ready, loc.staff);
    const rows = snapshot ? snapshot.rows : live;
    const counted = snapshot ? snapshot.counted : loc.sheet.counted;
    return {
      key: loc.key,
      title: loc.title,
      location: snapshot ? loc.title.toUpperCase() : sheetLocation(loc.title.toUpperCase(), loc.sheet),
      rows,
      ready: snapshot ? true : loc.sheet.ready,
      counted,
      waitingFor: snapshot ? [] : loc.sheet.waitingFor,
      notClosed: loc.sheet.notClosed,
      staffNames: snapshot ? snapshot.staffNames : loc.sheet.staffNames,
      sections: p.sections.filter((s) => LOCATION_SLUGS[loc.key].includes(s.slug)),
      upload: loc.upload
        ? { fileName: loc.upload.fileName, uploadedAt: loc.upload.uploadedAt, uploadedBy: loc.upload.uploadedBy }
        : null,
      lock: record?.lock ?? null,
      adjustments,
      // Checked as the sheet shows them, with the admin's changes to Receipt and Rejection.
      receiptDiffs: loc.upload ? receiptCheck(rows, shownStaffFigures(rows)) : [],
      receiptsEntered: loc.receiptsEntered,
    };
  });
  const withVista = locations.every((l) => l.rows.some((r) => r.inReport));
  const ready = locations.every((l) => l.ready);
  const waiting = locations.flatMap((l) => l.waitingFor);
  const counted = locations.flatMap((l) => l.counted);
  return {
    period: p.period,
    locations,
    overall: {
      rows: combineLocations(
        locations.map((l) => l.rows),
        { withVista, ready },
      ),
      location: sheetLocation("GOLD + LOBBY + LOUNGE", { counted, waitingFor: waiting }),
      withVista,
      ready,
      locked: locations.every((l) => l.lock),
      staffNames: [...new Set(locations.flatMap((l) => l.staffNames))],
    },
  };
}

/** The closing sheet is locked (its Vista report can no longer be replaced). */
export async function isClosingLocked(date: string, period: VistaPeriod, sheet: UploadSheet): Promise<boolean> {
  const { closingSheets } = await dataTables();
  const [row] = await db
    .select({ id: closingSheets.id })
    .from(closingSheets)
    .where(
      and(
        eq(closingSheets.businessDate, date),
        eq(closingSheets.period, period),
        eq(closingSheets.sheet, sheet),
        isNotNull(closingSheets.lockedAt),
      ),
    );
  return Boolean(row);
}
