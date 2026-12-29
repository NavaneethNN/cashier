import "server-only";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, type Tx, withTransaction } from "@kg/db";
import { appSettings, productCategories, products, sectionProducts, users } from "@kg/db/schema";
import { type DayStatus } from "@/lib/constants";
import { dataTables } from "@kg/core/test-mode";
import { type AuditEvent, dataAudit } from "@kg/core/audit";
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
  snapshotProducts,
  differencesOf,
  shownStaffFigures,
} from "@/lib/closing-sheet";
import { type PeriodInfo, periodInfo, receiptCheck, type ReceiptDiff, type VistaPeriod } from "@/lib/vista-period";
import { type Catalog, type CatalogGroup, DEFAULT_CATALOG, withProducts } from "@/lib/catalog";
import { getCatalog } from "@/lib/data/catalog";
import { getPeriodOpenings, getStockPlan, type LocationOpening, openingsStamp } from "@/lib/data/openings";
import { addDays } from "@kg/core/dates";
import {
  commonOn,
  modeOn,
  OPERATION_MODE_KEY,
  type OperationMode,
  type PreviousSheet,
  previousDifferencesFor,
  previousPeriods,
  readCommonHistory,
  readModeHistory,
  planKeys,
  SHIFT_PRODUCTS_KEY,
} from "@/lib/operation-mode";
import { sheetLocation, sheetTitle } from "@/lib/vista-sheet";

/** Each location's sheet, as messages and the audit log name it. */
export const SHEET_TITLE: Record<UploadSheet, string> = { gold: "Gold", "lobby-lounge": "Lobby + Lounge", kitchen: "Kitchen" };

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
  /** The products the sheet lists, under their categories (a locked sheet: as when it was locked). */
  groups: CatalogGroup[];
  lock: ClosingLock | null;
  /** The checkbox: the previous shift's difference is taken off each variance. */
  carry: boolean;
  /** The previous shift's same sheet is locked (else its figures may still change). */
  previousLocked: boolean;
  /** The previous shifts whose same sheet is not locked yet (empty when all are, and on a locked sheet). */
  previousOpen: PreviousSheet[];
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
  /** Operation 2: how many Stock Closing products are common to both shifts and how many separate (null in Operation 1). */
  split: { common: number; separate: number } | null;
  /**
   * Where Prev. shift difference comes from: one previous shift (label "Evening 13-12-2026",
   * products null), or (Operation 2 with common and separate products) one for each kind.
   */
  previous: { parts: (PreviousSheet & { mode: OperationMode; date: string; period: VistaPeriod })[] };
  locations: ClosingLocation[];
  overall: {
    rows: ClosingRow[];
    /** The products the Overall lists, under their categories. */
    groups: CatalogGroup[];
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

/** A locked sheet's snapshot (its rows in the order of `products`), or null while it is open. */
const lockedSnapshot = (record: SheetRecord | undefined, products: readonly string[]): ClosingSnapshot | null =>
  record?.lock ? readSnapshot(record.snapshot, products) : null;

/**
 * The products a period is worked out with: the Stock Closing products, and any product its locked
 * sheets hold that no longer is one (so they keep it and every sheet lines up with the others).
 */
const periodCatalog = (catalog: Catalog, records: Map<string, SheetRecord>): Catalog =>
  withProducts(
    catalog,
    [...records.values()].filter((r) => r.lock).flatMap((r) => snapshotProducts(r.snapshot)),
  );

/**
 * A period's Stock Closing: each location's sheet with the admin's adjustments applied
 * (or, once locked, exactly as it was locked), and the overall sheet adding them. Each
 * open sheet also gets the previous shift's differences (its same sheet as it is now),
 * taken off the variance when the sheet's checkbox is on; `previous: false` skips that
 * (used to read the previous shift itself).
 */
export async function getClosingPeriod(date: string, period: VistaPeriod, opts: { previous?: boolean } = {}): Promise<ClosingPeriod> {
  const plan = await getStockPlan(date);
  // Common products follow the shift-wise previous shift, separate ones (Operation 2) the same period the day before.
  const both = previousPeriods(plan, date, period);
  const prevs = both.map((p) => ({
    ...p,
    label: `${periodInfo(p.period).label} ${p.date.split("-").reverse().join("-")}`,
    products: both.length > 1 ? (p.mode === "shift" ? ("common" as const) : ("separate" as const)) : null,
  }));
  const recordsLoad = getClosingRecords(date, period);
  const catalogLoad = Promise.all([getCatalog(), recordsLoad]).then(([c, r]) => periodCatalog(c, r));
  // The physical openings (not needed to read the previous shift's differences).
  const openingsLoad = opts.previous === false ? Promise.resolve(null) : getPeriodOpenings(date, period, plan);
  // The previous shifts are read only while one of this period's sheets is open (a locked sheet keeps what it showed).
  const previousLoad: Promise<{ mode: OperationMode; sheet: PreviousSheet; data: ClosingPeriod }[] | null> =
    opts.previous === false
      ? Promise.resolve(null)
      : recordsLoad.then(async (r) =>
          (["gold", "lobby-lounge", "kitchen"] as const).every((k) => r.get(k)?.lock)
            ? null
            : Promise.all(
                prevs.map(async (p) => ({
                  mode: p.mode,
                  sheet: { label: p.label, products: p.products },
                  data: await getClosingPeriod(p.date, p.period, { previous: false }),
                })),
              ),
        );
  const [p, records, openings, catalog, sheetCatalog] = await Promise.all([
    catalogLoad.then((c) =>
      getPeriodSheet(
        date,
        period,
        recordsLoad.then((r) => ({ lobby: lockedSnapshot(r.get("lobby-lounge"), c.products), kitchen: lockedSnapshot(r.get("kitchen"), c.products) })),
        plan,
        c,
      ),
    ),
    recordsLoad,
    openingsLoad,
    catalogLoad,
    getCatalog(),
  ]);
  const previous = await previousLoad;
  /** A location's previous differences: each product's from the previous shift of the way it moves. */
  const previousDifferences = (key: UploadSheet): Map<string, number> =>
    previousDifferencesFor(
      plan,
      (previous ?? []).map((pv) => {
        const loc = pv.data.locations.find((l) => l.key === key);
        return { mode: pv.mode, differences: loc ? differencesOf(loc.rows) : new Map<string, number>() };
      }),
    );
  const locations = p.locations.map((loc): ClosingLocation => {
    const record = records.get(loc.key);
    const adjustments = record?.adjustments ?? {};
    const snapshot = lockedSnapshot(record, catalog.products);
    const carry = snapshot ? snapshot.carry === true : (record?.carry ?? false);
    const prevLocs = (previous ?? []).map((pv) => ({ sheet: pv.sheet, lock: pv.data.locations.find((l) => l.key === loc.key)?.lock ?? null }));
    const prevOpen = prevLocs.filter((l) => l.lock === null).map((l) => l.sheet);
    const opening = openings?.get(loc.key) ?? null;
    const live = carryShortage(
      // Physical variance only once the sheet can be compared: its Vista report (the Kitchen's needs the Lobby
      // report too) and every section's closing are in, so it never shows a shortage that is only a missing figure.
      applyAdjustments(loc.rows, adjustments, loc.sheet.ready, loc.staff, {
        figures: opening?.figures ?? null,
        vistaIn: loc.vistaIn && !loc.missingReport && loc.sheet.ready,
      }),
      previousDifferences(loc.key),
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
      // A sheet locked before categories listed the paper sheet's products.
      groups: snapshot ? (snapshot.sheet ?? DEFAULT_CATALOG.sheets[loc.key]) : sheetCatalog.sheets[loc.key],
      lock: record?.lock ?? null,
      carry,
      previousLocked: snapshot ? true : prevLocs.length > 0 && prevOpen.length === 0,
      previousOpen: snapshot ? [] : prevOpen,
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
    mode: plan.mode,
    split:
      plan.mode === "day"
        ? { common: planKeys(plan).filter((k) => plan.common.has(k)).length, separate: planKeys(plan).filter((k) => !plan.common.has(k)).length }
        : null,
    previous: { parts: prevs },
    locations,
    overall: {
      rows: combineLocations(
        locations.map((l) => l.rows),
        { withVista, ready, carry: locations.map((l) => l.carry), labels: locations.map((l) => sheetTitle(l.key)) },
      ),
      groups: sheetCatalog.sheets.overall,
      location: sheetLocation("GOLD + LOBBY + LOUNGE + KITCHEN", { counted, waitingFor: waiting }),
      withVista,
      ready,
      locked: locations.every((l) => l.lock),
      carry: locations.filter((l) => l.carry).map((l) => l.title),
      staffNames: [...new Set(locations.flatMap((l) => l.staffNames))],
    },
  };
}

/** The locked closing sheets of a day that use a section's count of a shift, e.g. "Gold evening shift". */
export async function lockedSheetsWith(date: string, sectionSlug: string, shift: string): Promise<string[]> {
  const { closingSheets } = await dataTables();
  const rows = await db
    .select({ period: closingSheets.period, sheet: closingSheets.sheet })
    .from(closingSheets)
    .where(and(eq(closingSheets.businessDate, date), isNotNull(closingSheets.lockedAt)));
  return rows
    .filter((r) => LOCATION_SLUGS[r.sheet as UploadSheet]?.includes(sectionSlug))
    .map((r) => ({ sheet: r.sheet as UploadSheet, info: periodInfo(r.period as VistaPeriod) }))
    .filter(({ info }) => info.shift === shift || (info.movementShifts as string[]).includes(shift))
    .map(({ sheet, info }) => `${SHEET_TITLE[sheet]} ${info.title.toLowerCase()}`);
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
  const snapshot = row ? readSnapshot(row.snapshot, []) : null;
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
  const { closingSheets, vistaUploads, stockEntries, stockEntryItems, stockMovements } = await dataTables();
  const where = and(eq(closingSheets.businessDate, date), eq(closingSheets.period, period), eq(closingSheets.sheet, sheet));
  const sheetQuery = (tx ?? db).select({ adjustments: closingSheets.adjustments, carry: closingSheets.carryShortage }).from(closingSheets).where(where);
  // Staff counts and admin corrections, as they read: not `updated_at`, which closing the counts bumps
  // too, so locking another sheet of the day (it closes its counts) would look like a change here.
  // Stock entries of the day before too: an opening may be carried forward from its closing.
  const countsQuery = (tx ?? db).execute<{ v: string | null }>(sql`
    select md5(string_agg(concat_ws('|',
      (to_jsonb(e) - 'closed_at' - 'closed_by' - 'updated_at')::text,
      (select md5(string_agg((to_jsonb(i) - 'updated_at')::text, ',' order by i.id)) from ${stockEntryItems} i where i.stock_entry_id = e.id)
    ), ',' order by e.id)) as v
    from ${stockEntries} e
    where e.business_date between ${addDays(date, -1)} and ${date}`);
  // Receipts and rejections of the day: every write bumps updated_at (a removed line lowers the count).
  const movementsQuery = (tx ?? db)
    .select({ rows: sql<string>`count(*)::text`, last: sql<string | null>`max(${stockMovements.updatedAt})::text` })
    .from(stockMovements)
    .where(eq(stockMovements.businessDate, date));
  // The operation and Operation 2's split, read afresh (not the request's cached copy), so a change
  // made while the sheet is being locked shows; inside the lock they wait until it is done.
  const settingsQuery = (tx ?? db)
    .select({ key: appSettings.key, value: appSettings.value })
    .from(appSettings)
    .where(inArray(appSettings.key, [OPERATION_MODE_KEY, SHIFT_PRODUCTS_KEY]));
  // The categories, the products' categories and the section ticks decide which products the sheet holds and lists.
  const catalogQuery = (tx ?? db).execute<{ v: string }>(sql`
    select concat_ws('|',
      (select count(*) || '@' || coalesce(max(${productCategories.updatedAt})::text, '') from ${productCategories}),
      (select count(*) || '@' || coalesce(max(${products.updatedAt})::text, '') from ${products}),
      (select count(*) || '@' || coalesce(max(${sectionProducts.updatedAt})::text, '') from ${sectionProducts})
    ) as v`);
  const [[row], uploads, counts, [movements], openings, settings, catalogRows] = await Promise.all([
    tx ? sheetQuery.for("update") : sheetQuery,
    (tx ?? db)
      .select({ sheet: vistaUploads.sheet, uploadedAt: vistaUploads.uploadedAt })
      .from(vistaUploads)
      .where(and(eq(vistaUploads.businessDate, date), eq(vistaUploads.period, period))),
    countsQuery,
    movementsQuery,
    openingsStamp(date),
    tx ? settingsQuery.for("share") : settingsQuery,
    catalogQuery,
  ]);
  const setting = (key: string) => settings.find((s) => s.key === key)?.value;
  const mode = modeOn(readModeHistory(setting(OPERATION_MODE_KEY)), date);
  const adjustments = readAdjustments(row?.adjustments);
  return JSON.stringify({
    carry: row?.carry ?? false,
    adjustments: Object.keys(adjustments)
      .sort()
      .map((k) => [k, adjustments[k]]),
    uploads: uploads.map((u) => `${u.sheet}@${u.uploadedAt.toISOString()}`).sort(),
    counts: counts.rows[0]?.v ?? "",
    movements: [movements?.rows, movements?.last],
    openings,
    catalog: catalogRows.rows[0]?.v ?? "",
    mode,
    // Operation 2's split decides each product's opening, closing and previous shift.
    common: mode === "day" ? [...commonOn(readCommonHistory(setting(SHIFT_PRODUCTS_KEY), null), date)].sort() : [],
  });
}

/**
 * Saves an uploaded Vista report unless its sheet is locked (or, for the Lobby report, a
 * locked Kitchen sheet holds figures from it), checked in the same transaction as the save.
 * `event` is its audit entry, saved with it. Returns why it was refused, or null once saved.
 */
export async function saveVistaUploadUnlessLocked(opts: VistaUploadInput, event: AuditEvent): Promise<"locked" | "kitchen-holds-lobby" | null> {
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
      const snapshot = kitchen ? readSnapshot(kitchen.snapshot, []) : null;
      // A locked Kitchen sheet whose snapshot cannot be read is treated as holding the report.
      if (kitchen && (!snapshot || (snapshot.fromLobby ?? []).length > 0)) return "kitchen-holds-lobby";
    }
    await saveVistaUpload(opts, tx);
    await dataAudit(event, tx);
    return null;
  });
}
