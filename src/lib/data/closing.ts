import "server-only";
import { and, between, eq, isNotNull, sql } from "drizzle-orm";
import { db, type Tx, withTransaction } from "@/db";
import { users } from "@/db/schema";
import { type DayStatus } from "@/lib/constants";
import { dataTables } from "@/lib/data/mode";
import { getPeriodSheet, saveVistaUpload, type UploadSheet, type VistaUploadInput } from "@/lib/data/vista";
import {
  type Adjustments,
  applyAdjustments,
  carryShortage,
  type ClosingRow,
  type ClosingSnapshot,
  combineLocations,
  readAdjustments,
  readSnapshot,
  differencesOf,
  shownStaffFigures,
} from "@/lib/closing-sheet";
import { type PeriodInfo, periodInfo, previousShift, receiptCheck, type ReceiptDiff, type VistaPeriod } from "@/lib/vista-period";
import { VISTA_PRODUCTS } from "@/lib/vista-products";
import { getModeOn, getPeriodOpenings, type LocationOpening, openingsStamp } from "@/lib/data/openings";
import { addDays } from "@/lib/dates";
import type { OperationMode } from "@/lib/operation-mode";
import { sheetLocation, sheetTitle } from "@/lib/vista-sheet";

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
  /** The checkbox: the previous shift's difference is taken off each variance. */
  carry: boolean;
  /** The previous shift's same sheet is locked (else its figures may still change). */
  previousLocked: boolean;
  /** The adjustments saved for the sheet (also while locked, for reference). */
  adjustments: Adjustments;
  receiptDiffs: ReceiptDiff[];
  receiptsEntered: number;
  /** The sheet's physical opening: where it comes from and what is missing (null on a locked sheet). */
  opening: Pick<LocationOpening, "missing" | "parts" | "shifts"> | null;
};

export type ClosingPeriod = {
  period: PeriodInfo;
  /** Admin → Settings → Stock operation. */
  mode: OperationMode;
  /** The shift whose closing is this period's opening, e.g. { date, period: "evening", label: "Evening 13-12-2026" }. */
  previous: { date: string; period: VistaPeriod; label: string };
  locations: ClosingLocation[];
  overall: {
    rows: ClosingRow[];
    location: string;
    /** The Gold and Lobby reports are in (the overall sheet's Vista columns are filled; the Kitchen's own report is optional). */
    withVista: boolean;
    ready: boolean;
    /** Every location is locked. */
    locked: boolean;
    /** Locations whose checkbox is on (their shortages are taken off the overall variance). */
    carry: string[];
    staffNames: string[];
  };
};

type SheetRecord = { adjustments: Adjustments; carry: boolean; lock: ClosingLock | null; snapshot: unknown };

/** The saved closing work of a date and period, by location. */
async function getClosingRecords(date: string, period: VistaPeriod): Promise<Map<string, SheetRecord>> {
  const { closingSheets } = await dataTables();
  const rows = await db
    .select({
      sheet: closingSheets.sheet,
      adjustments: closingSheets.adjustments,
      carry: closingSheets.carryShortage,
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
        carry: r.carry,
        lock: r.lockedAt ? { at: r.lockedAt, by: r.lockedBy } : null,
        snapshot: r.snapshot,
      },
    ]),
  );
}

/** A locked sheet's snapshot, or null while it is open. */
const lockedSnapshot = (record: SheetRecord | undefined): ClosingSnapshot | null =>
  record?.lock ? readSnapshot(record.snapshot, VISTA_PRODUCTS) : null;

/**
 * A period's Stock Closing: each location's sheet with the admin's adjustments applied
 * (or, once locked, exactly as it was locked), and the overall sheet adding them. Each
 * open sheet also gets the previous shift's differences (its same sheet as it is now),
 * taken off the variance when the sheet's checkbox is on; `previous: false` skips that
 * (used to read the previous shift itself).
 */
export async function getClosingPeriod(date: string, period: VistaPeriod, opts: { previous?: boolean } = {}): Promise<ClosingPeriod> {
  const mode = await getModeOn(date);
  const prev = previousShift(date, period, mode);
  const recordsLoad = getClosingRecords(date, period);
  // The physical openings (not needed to read the previous shift's differences).
  const openingsLoad = opts.previous === false ? Promise.resolve(null) : getPeriodOpenings(date, period, mode);
  // The previous shift is read only while one of this period's sheets is open (a locked sheet keeps what it showed).
  const previousLoad: Promise<ClosingPeriod | null> =
    opts.previous === false
      ? Promise.resolve(null)
      : recordsLoad.then(async (r) =>
          (["gold", "lobby-lounge", "kitchen"] as const).every((k) => r.get(k)?.lock) ? null : getClosingPeriod(prev.date, prev.period, { previous: false }),
        );
  const [p, records, openings] = await Promise.all([
    getPeriodSheet(
      date,
      period,
      recordsLoad.then((r) => ({ lobby: lockedSnapshot(r.get("lobby-lounge")), kitchen: lockedSnapshot(r.get("kitchen")) })),
      mode,
    ),
    recordsLoad,
    openingsLoad,
  ]);
  const previous = await previousLoad;
  const locations = p.locations.map((loc): ClosingLocation => {
    const record = records.get(loc.key);
    const adjustments = record?.adjustments ?? {};
    const snapshot = lockedSnapshot(record);
    const carry = snapshot ? snapshot.carry === true : (record?.carry ?? false);
    const prevLoc = previous?.locations.find((l) => l.key === loc.key);
    const opening = openings?.get(loc.key) ?? null;
    const live = carryShortage(
      // Physical variance only once the sheet can be compared: its Vista report (the Kitchen's needs the Lobby
      // report too) and every section's closing are in, so it never shows a shortage that is only a missing figure.
      applyAdjustments(loc.rows, adjustments, loc.sheet.ready, loc.staff, {
        figures: opening?.figures ?? null,
        vistaIn: loc.vistaIn && !loc.missingReport && loc.sheet.ready,
      }),
      prevLoc ? differencesOf(prevLoc.rows) : new Map(),
      carry,
    );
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
      carry,
      previousLocked: snapshot ? true : (prevLoc?.lock ?? null) !== null,
      adjustments,
      // Checked as the sheet shows them, with the admin's changes to Receipt and Rejection.
      receiptDiffs: (snapshot ? true : loc.vistaIn) ? receiptCheck(rows, shownStaffFigures(rows)) : [],
      receiptsEntered: loc.receiptsEntered,
      opening: snapshot || !opening ? null : { missing: opening.missing, parts: opening.parts, shifts: opening.shifts },
    };
  });
  const withVista = locations.every((l) => l.vistaIn);
  const ready = locations.every((l) => l.ready);
  const waiting = locations.flatMap((l) => l.waitingFor);
  const counted = locations.flatMap((l) => l.counted);
  return {
    period: p.period,
    mode,
    previous: { ...prev, label: `${periodInfo(prev.period).label} ${prev.date.split("-").reverse().join("-")}` },
    locations,
    overall: {
      rows: combineLocations(
        locations.map((l) => l.rows),
        { withVista, ready, carry: locations.map((l) => l.carry), labels: locations.map((l) => sheetTitle(l.key)) },
      ),
      location: sheetLocation("GOLD + LOBBY + LOUNGE + KITCHEN", { counted, waitingFor: waiting }),
      withVista,
      ready,
      locked: locations.every((l) => l.lock),
      carry: locations.filter((l) => l.carry).map((l) => l.title),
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
  const snapshot = row ? readSnapshot(row.snapshot, VISTA_PRODUCTS) : null;
  // A locked sheet whose snapshot cannot be read is treated as holding the report.
  return row ? (snapshot ? (snapshot.fromLobby ?? []).length > 0 : true) : false;
}

/**
 * Locking a period's sheets and replacing its Vista reports wait for each other (a lock
 * held until the transaction ends), so a report cannot change under a sheet being locked.
 */
export async function serializeClosingPeriod(tx: Tx, date: string, period: VistaPeriod): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`closing:${date}:${period}`}))`);
}

/**
 * What a sheet's lock snapshot is built from that can change meanwhile: the sheet's
 * adjustments and the period's Vista uploads. Compared before and inside the lock, so a
 * change made in between (another tab, a report replaced) is never left out of the locked
 * sheet. Inside a transaction the sheet's row is locked, so adjustments wait for the lock.
 */
export async function closingStamp(date: string, period: VistaPeriod, sheet: UploadSheet, tx?: Tx): Promise<string> {
  const { closingSheets, vistaUploads, stockEntries, stockMovements } = await dataTables();
  const mode = await getModeOn(date);
  const where = and(eq(closingSheets.businessDate, date), eq(closingSheets.period, period), eq(closingSheets.sheet, sheet));
  const sheetQuery = (tx ?? db).select({ adjustments: closingSheets.adjustments, carry: closingSheets.carryShortage }).from(closingSheets).where(where);
  // Staff counts, admin corrections and receipts/rejections of the day: every write bumps
  // updated_at (a removed receipt line lowers the count), so any change shows in the stamp.
  // Stock entries of the day before too: an opening may be carried forward from its closing.
  const staffQuery = (table: typeof stockEntries | typeof stockMovements) =>
    (tx ?? db)
      .select({ rows: sql<string>`count(*)::text`, last: sql<string | null>`max(${table.updatedAt})::text` })
      .from(table)
      .where(table === stockEntries ? between(table.businessDate, addDays(date, -1), date) : eq(table.businessDate, date));
  const [[row], uploads, [entries], [movements], openings] = await Promise.all([
    tx ? sheetQuery.for("update") : sheetQuery,
    (tx ?? db)
      .select({ sheet: vistaUploads.sheet, uploadedAt: vistaUploads.uploadedAt })
      .from(vistaUploads)
      .where(and(eq(vistaUploads.businessDate, date), eq(vistaUploads.period, period))),
    staffQuery(stockEntries),
    staffQuery(stockMovements),
    openingsStamp(date),
  ]);
  const adjustments = readAdjustments(row?.adjustments);
  return JSON.stringify({
    carry: row?.carry ?? false,
    adjustments: Object.keys(adjustments)
      .sort()
      .map((k) => [k, adjustments[k]]),
    uploads: uploads.map((u) => `${u.sheet}@${u.uploadedAt.toISOString()}`).sort(),
    counts: [entries?.rows, entries?.last, movements?.rows, movements?.last],
    openings,
    mode,
  });
}

/**
 * Saves an uploaded Vista report unless its sheet is locked (or, for the Lobby report, a
 * locked Kitchen sheet holds figures from it), checked in the same transaction as the save.
 * Returns why it was refused, or null once saved.
 */
export async function saveVistaUploadUnlessLocked(opts: VistaUploadInput): Promise<"locked" | "kitchen-holds-lobby" | null> {
  const { closingSheets } = await dataTables();
  return withTransaction(async (tx) => {
    await serializeClosingPeriod(tx, opts.date, opts.period);
    const locked = await tx
      .select({ sheet: closingSheets.sheet, snapshot: closingSheets.snapshot })
      .from(closingSheets)
      .where(and(eq(closingSheets.businessDate, opts.date), eq(closingSheets.period, opts.period), isNotNull(closingSheets.lockedAt)));
    if (locked.some((r) => r.sheet === opts.sheet)) return "locked";
    if (opts.sheet === "lobby-lounge") {
      const kitchen = locked.find((r) => r.sheet === "kitchen");
      const snapshot = kitchen ? readSnapshot(kitchen.snapshot, VISTA_PRODUCTS) : null;
      // A locked Kitchen sheet whose snapshot cannot be read is treated as holding the report.
      if (kitchen && (!snapshot || (snapshot.fromLobby ?? []).length > 0)) return "kitchen-holds-lobby";
    }
    await saveVistaUpload(opts, tx);
    return null;
  });
}
