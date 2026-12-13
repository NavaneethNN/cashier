import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { type DayStatus } from "@/lib/constants";
import { dataTables } from "@/lib/data/mode";
import { getPeriodSheet, type UploadSheet } from "@/lib/data/vista";
import {
  type Adjustments,
  applyAdjustments,
  type ClosingRow,
  type ClosingSnapshot,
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
  kitchen: ["kitchen"],
};

export type ClosingLock = { at: Date; by: string | null };

/** One location's Stock Closing sheet (Gold, Lobby + Lounge or Kitchen) in a period. */
export type ClosingLocation = {
  key: UploadSheet;
  /** "Gold", "Lobby" (Lobby and Lounge counted together) or "Kitchen". */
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
  /** The location's own Vista report (the Kitchen's is optional). */
  upload: { fileName: string; uploadedAt: Date; uploadedBy: string | null } | null;
  /** The Vista columns are filled (Kitchen: from its own report and/or the Lobby report). */
  vistaIn: boolean;
  /** The report still needed before locking ("Gold", "Lobby"), or null. */
  missingReport: string | null;
  /** Kitchen: products whose figures come from the Lobby report; Lobby: its products shown on the Kitchen sheet. */
  lobbyKitchen: string[];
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
    /** The Gold and Lobby reports are in (the overall sheet's Vista columns are filled; the Kitchen's own report is optional). */
    withVista: boolean;
    ready: boolean;
    /** Every location is locked. */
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

/** A locked sheet's snapshot, or null while it is open. */
const lockedSnapshot = (record: SheetRecord | undefined): ClosingSnapshot | null =>
  record?.lock ? readSnapshot(record.snapshot, VISTA_PRODUCTS.length) : null;

/**
 * A period's Stock Closing: each location's sheet with the admin's adjustments applied
 * (or, once locked, exactly as it was locked), and the overall sheet adding them.
 */
export async function getClosingPeriod(date: string, period: VistaPeriod): Promise<ClosingPeriod> {
  const recordsLoad = getClosingRecords(date, period);
  const [p, records] = await Promise.all([
    getPeriodSheet(
      date,
      period,
      recordsLoad.then((r) => ({ lobby: lockedSnapshot(r.get("lobby-lounge")), kitchen: lockedSnapshot(r.get("kitchen")) })),
    ),
    recordsLoad,
  ]);
  const locations = p.locations.map((loc): ClosingLocation => {
    const record = records.get(loc.key);
    const adjustments = record?.adjustments ?? {};
    const snapshot = lockedSnapshot(record);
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
      vistaIn: snapshot ? true : loc.vistaIn,
      missingReport: snapshot ? null : loc.missingReport,
      lobbyKitchen: loc.key === "kitchen" && snapshot ? (snapshot.fromLobby ?? []) : loc.lobbyKitchen,
      lock: record?.lock ?? null,
      adjustments,
      // Checked as the sheet shows them, with the admin's changes to Receipt and Rejection.
      receiptDiffs: (snapshot ? true : loc.vistaIn) ? receiptCheck(rows, shownStaffFigures(rows)) : [],
      receiptsEntered: loc.receiptsEntered,
    };
  });
  const withVista = locations.every((l) => l.vistaIn);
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
      location: sheetLocation("GOLD + LOBBY + LOUNGE + KITCHEN", { counted, waitingFor: waiting }),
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

/**
 * The Kitchen sheet of the period is locked with figures taken from the Lobby report,
 * so the Lobby report cannot be replaced until it is unlocked.
 */
export async function kitchenHoldsLobbyReport(date: string, period: VistaPeriod): Promise<boolean> {
  const { closingSheets } = await dataTables();
  const [row] = await db
    .select({ snapshot: closingSheets.snapshot })
    .from(closingSheets)
    .where(
      and(
        eq(closingSheets.businessDate, date),
        eq(closingSheets.period, period),
        eq(closingSheets.sheet, "kitchen"),
        isNotNull(closingSheets.lockedAt),
      ),
    );
  const snapshot = row ? readSnapshot(row.snapshot, VISTA_PRODUCTS.length) : null;
  // A locked sheet whose snapshot cannot be read is treated as holding the report.
  return row ? (snapshot ? (snapshot.fromLobby ?? []).length > 0 : true) : false;
}
