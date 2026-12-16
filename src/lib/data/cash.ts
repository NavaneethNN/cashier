import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, exists, gte, inArray, isNull, lte, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { dataTables, isTestMode } from "@/lib/data/mode";
import { appSettings, cashReconciliations, users } from "@/db/schema";
import { type CashStatus, fullCounts, STAFF_CASH_HISTORY_DAYS } from "@/lib/cash";
import { addDays, getBusinessDate } from "@/lib/dates";
import { type CashWindow, cashWindow } from "@/lib/cash-window";
import { businessDayEnd, WEEK_OFF, type WorkShift } from "@/lib/shifts";
import { getRoster } from "./allocation";
import { getMyShift, getShiftMap } from "./shifts";
import { declaresCash } from "@/lib/roles";
import type { VoucherStatus } from "@/lib/vouchers";
import { linesOf, mustDeclare, type VistaReportLine, type VistaReportView } from "@/lib/vista-cash";
import type { HistoryDay } from "@/lib/cash-history";
import { isCashAccount } from "./staff-filter";

/* ------------------------------------------------------------------ */
/* Admin → Settings: staff OK before locking                           */
/* ------------------------------------------------------------------ */

export const CASH_LOCK_APPROVAL_KEY = "cash_lock_approval";

export type CashLockApproval = { enabled: boolean; since: string | null; byName: string | null };

/**
 * On (the default): Lock sends the final figures to the staff member, and the
 * record locks when they press OK. Off: the admin locks straight away and the
 * staff member is told. A correction always needs the staff member's approval.
 * Read once per request.
 */
export const getCashLockApproval = cache(async (): Promise<CashLockApproval> => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, CASH_LOCK_APPROVAL_KEY));
  const v = (row?.value ?? {}) as Partial<CashLockApproval>;
  const since = typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null;
  return { enabled: v.enabled !== false, since, byName: typeof v.byName === "string" ? v.byName : null };
});

export type Figures = { counts: Record<number, number>; card: number };
export type EditChanges = { before: Figures; after: Figures };

/** A request the staff member must answer, exactly as they are shown it. */
export type CashRequestView = {
  id: string;
  kind: "EDIT" | "LOCK";
  cash: number;
  card: number;
  expectedCash: number;
  expectedCard: number;
  changes: EditChanges | null;
  requestedAt: Date;
};

export type DeclarationView = {
  id: string;
  userId: string;
  businessDate: string;
  status: CashStatus;
  /** Notes + coins + change cash + vouchers not rejected. */
  cash: number;
  card: number;
  /** Change cash handed to another staff member (part of `cash`). */
  change: number;
  /** Vouchers that count (not rejected): part of `cash`. */
  voucher: number;
  /** Every voucher on this declaration, oldest first. */
  vouchers: VoucherView[];
  counts: Record<number, number>;
  submittedAt: Date;
  version: number;
  pending: CashRequestView | null;
  /** Locked by the admin without the staff member's OK: when they were told, and when they pressed OK. */
  notice: { createdAt: Date; seenAt: Date | null } | null;
};

/** A voucher as staff and the duty officer see it. The photo is fetched separately by its id. */
export type VoucherView = {
  id: string;
  amount: number;
  status: VoucherStatus;
  note: string | null;
  photoId: string;
  /** Earlier photos (each rejected), oldest first. */
  previousPhotoIds: string[];
  verifiedBy: string | null;
  verifiedAt: Date | null;
  createdAt: Date;
};

export type ReconView = {
  expectedCash: number | null;
  expectedCard: number | null;
  updatedAt: Date;
  cashDiff: number | null;
  cardDiff: number | null;
  overall: number | null;
  lockedAt: Date | null;
};

/** JSON keys are strings: { "50000": 3 } → { 50000: 3 }. */
function figuresOf(raw: unknown): Figures {
  const f = (raw ?? {}) as { counts?: Record<string, number>; card?: number };
  return {
    counts: fullCounts(Object.entries(f.counts ?? {}).map(([d, count]) => ({ denomination: Number(d), count: Number(count) }))),
    card: Number(f.card ?? 0),
  };
}

function changesOf(raw: unknown): EditChanges | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as { before?: unknown; after?: unknown };
  return { before: figuresOf(c.before), after: figuresOf(c.after) };
}

async function load(where: ReturnType<typeof and>, order: "asc" | "desc" = "desc"): Promise<DeclarationView[]> {
  const { cashDeclarations, cashDeclarationDenominations, cashRequests, cashLockNotices, cashVouchers } = await dataTables();
  const rows = await db
    .select()
    .from(cashDeclarations)
    .where(where)
    .orderBy(order === "desc" ? desc(cashDeclarations.businessDate) : asc(cashDeclarations.businessDate));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [lines, pending, notices, vouchers] = await Promise.all([
    db.select().from(cashDeclarationDenominations).where(inArray(cashDeclarationDenominations.declarationId, ids)),
    db
      .select()
      .from(cashRequests)
      .where(and(inArray(cashRequests.declarationId, ids), eq(cashRequests.status, "PENDING"))),
    db.select().from(cashLockNotices).where(inArray(cashLockNotices.declarationId, ids)),
    db
      .select({
        id: cashVouchers.id,
        declarationId: cashVouchers.declarationId,
        amount: cashVouchers.amountPaise,
        status: cashVouchers.status,
        note: cashVouchers.note,
        photoId: cashVouchers.photoId,
        previousPhotoIds: cashVouchers.previousPhotoIds,
        verifiedBy: users.fullName,
        verifiedAt: cashVouchers.verifiedAt,
        createdAt: cashVouchers.createdAt,
      })
      .from(cashVouchers)
      .leftJoin(users, eq(users.id, cashVouchers.verifiedBy))
      .where(inArray(cashVouchers.declarationId, ids))
      .orderBy(asc(cashVouchers.createdAt), asc(cashVouchers.id)),
  ]);
  return rows.map((r) => {
    const req = pending.find((p) => p.declarationId === r.id);
    const notice = notices.find((n) => n.declarationId === r.id);
    return {
      id: r.id,
      userId: r.userId,
      businessDate: r.businessDate,
      status: r.status,
      cash: r.cashTotalPaise,
      card: r.cardTotalPaise,
      change: r.changeOutPaise,
      voucher: r.voucherPaise,
      vouchers: vouchers
        .filter((v) => v.declarationId === r.id)
        .map((v) => ({
          id: v.id,
          amount: v.amount,
          status: v.status as VoucherStatus,
          note: v.note,
          photoId: v.photoId,
          previousPhotoIds: v.previousPhotoIds ?? [],
          verifiedBy: v.verifiedBy,
          verifiedAt: v.verifiedAt,
          createdAt: v.createdAt,
        })),
      counts: fullCounts(
        lines.filter((l) => l.declarationId === r.id).map((l) => ({ denomination: l.denominationPaise, count: l.count })),
      ),
      submittedAt: r.submittedAt,
      version: r.version,
      pending: req
        ? {
            id: req.id,
            kind: req.kind as "EDIT" | "LOCK",
            cash: req.cashPaise,
            card: req.cardPaise,
            expectedCash: req.expectedCashPaise,
            expectedCard: req.expectedCardPaise,
            changes: changesOf(req.changes),
            requestedAt: req.requestedAt,
          }
        : null,
      notice: notice ? { createdAt: notice.createdAt, seenAt: notice.seenAt } : null,
    };
  });
}

function reconOf(r: typeof cashReconciliations.$inferSelect): ReconView {
  return {
    expectedCash: r.expectedCashPaise,
    expectedCard: r.expectedCardPaise,
    updatedAt: r.updatedAt,
    cashDiff: r.cashDiffPaise,
    cardDiff: r.cardDiffPaise,
    overall: r.overallDiffPaise,
    lockedAt: r.lockedAt,
  };
}

export type StaffCashDay = DeclarationView & {
  /** Only once locked: the Vista figures and the result. Staff never see Vista figures before. */
  locked: ReconView | null;
};

/**
 * One staff member's declarations, newest first: the last 60 days, plus any
 * older one still open (not locked, or locked with a notice they haven't seen).
 * Vista figures only for locked days (and inside pending requests).
 */
export async function getMyCash(userId: string): Promise<StaffCashDay[]> {
  const { cashDeclarations, cashReconciliations, cashLockNotices } = await dataTables();
  const since = addDays(getBusinessDate(), -STAFF_CASH_HISTORY_DAYS);
  const unseenNotice = exists(
    db
      .select({ one: cashLockNotices.declarationId })
      .from(cashLockNotices)
      .where(and(eq(cashLockNotices.declarationId, cashDeclarations.id), isNull(cashLockNotices.seenAt))),
  );
  const days = await load(
    and(eq(cashDeclarations.userId, userId), or(gte(cashDeclarations.businessDate, since), ne(cashDeclarations.status, "LOCKED"), unseenNotice)),
  );
  const lockedDates = days.filter((d) => d.status === "LOCKED").map((d) => d.businessDate);
  const recons = lockedDates.length
    ? await db
        .select()
        .from(cashReconciliations)
        .where(and(eq(cashReconciliations.userId, userId), inArray(cashReconciliations.businessDate, lockedDates)))
    : [];
  return days.map((d) => {
    const r = d.status === "LOCKED" ? recons.find((x) => x.businessDate === d.businessDate && x.lockedAt) : undefined;
    return { ...d, locked: r ? reconOf(r) : null };
  });
}

export type AdminCashRow = {
  userId: string;
  fullName: string;
  username: string;
  /** A duty officer (declares cash like staff, never on the roster). */
  officer: boolean;
  /** The signed-in duty officer's own record: someone else reconciles and locks it (set by the admin page). */
  own?: boolean;
  /** Roster shift that day; null when not on the roster (declared anyway). */
  shift: WorkShift | null;
  /** When this person can declare (for someone who has not yet). */
  window: CashWindow;
  /** On week off that day (listed only if they declared before the roster changed). */
  weekOff: boolean;
  declaration: DeclarationView | null;
  recon: ReconView | null;
  /** Who this person's change cash went to (the latest handover that was not rejected). */
  changeTo?: string | null;
  /** The receiver has not yet accepted or rejected this person's change cash: not ready to lock. */
  changePending?: boolean;
  /** A voucher of theirs has not been checked yet: not ready to lock. */
  voucherPending?: boolean;
  /** Their line in the day's saved Vista report (null: not in it, or no report yet). */
  vista?: VistaReportLine | null;
};

/**
 * One row per person who could declare on a day (everyone with a working
 * roster shift, i.e. not on week off), plus anyone else who declared or is in
 * `alsoIds` (e.g. the day's Vista report).
 */
export async function getDayCash(businessDate: string, alsoIds: string[] = []): Promise<AdminCashRow[]> {
  const { cashDeclarations, cashReconciliations, cashReopenings } = await dataTables();
  const [roster, shiftMap, declarations, recons, reopenings] = await Promise.all([
    getRoster(businessDate),
    getShiftMap(),
    load(eq(cashDeclarations.businessDate, businessDate)),
    db.select().from(cashReconciliations).where(eq(cashReconciliations.businessDate, businessDate)),
    db.select().from(cashReopenings).where(eq(cashReopenings.businessDate, businessDate)),
  ]);
  const shifts = new Map(Object.entries(roster).flatMap(([userId, id]) => (shiftMap.has(id) ? [[userId, shiftMap.get(id)!] as const] : [])));
  const ids = [...new Set([...shifts.keys(), ...declarations.map((d) => d.userId), ...recons.map((r) => r.userId), ...alsoIds])];
  if (ids.length === 0) return [];
  const people = await db
    .select({ id: users.id, fullName: users.fullName, username: users.username, role: users.role })
    .from(users)
    .where(inArray(users.id, ids));
  return people
    .filter((p) => declaresCash(p.role))
    .map((p) => {
      const r = recons.find((x) => x.userId === p.id);
      return {
        userId: p.id,
        fullName: p.fullName,
        username: p.username,
        officer: p.role === "DUTY_OFFICER",
        shift: shifts.get(p.id) ?? null,
        weekOff: roster[p.id] === WEEK_OFF,
        window: cashWindow(
          businessDate,
          roster[p.id] === WEEK_OFF ? WEEK_OFF : (shifts.get(p.id) ?? null),
          reopenings.find((x) => x.userId === p.id)?.until ?? null,
        ),
        declaration: declarations.find((d) => d.userId === p.id) ?? null,
        recon: r ? reconOf(r) : null,
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

/* ------------------------------------------------------------------ */
/* Vista's shift summary: who must declare                             */
/* ------------------------------------------------------------------ */

/** The Cashier Shift Summary the admin saved for a date, or null. */
export async function getVistaReport(businessDate: string): Promise<VistaReportView | null> {
  const { cashVistaReports } = await dataTables();
  const [r] = await db
    .select({
      businessDate: cashVistaReports.businessDate,
      fileName: cashVistaReports.fileName,
      period: cashVistaReports.period,
      lines: cashVistaReports.lines,
      uploadedAt: cashVistaReports.uploadedAt,
      uploadedBy: users.fullName,
    })
    .from(cashVistaReports)
    .leftJoin(users, eq(users.id, cashVistaReports.uploadedBy))
    .where(eq(cashVistaReports.businessDate, businessDate));
  return r ? { ...r, lines: linesOf(r.lines) } : null;
}

export type CashBoardData = {
  report: VistaReportView | null;
  /**
   * With a report: everyone in it who took cash or card, then anyone else who
   * declared anyway (`vista` null). Without: everyone who declared or has
   * Vista figures, or with `everyone` all on duty.
   */
  rows: AdminCashRow[];
  /** Report lines with no staff account (no one has that Vista user number as Staff ID). */
  unmatched: VistaReportLine[];
};

/** The admin's cash list for a day (also what the Excel holds). */
export async function getCashBoard(businessDate: string, { everyone = false } = {}): Promise<CashBoardData> {
  const report = await getVistaReport(businessDate);
  const must = report ? mustDeclare(report.lines) : new Set<string>();
  const all = await getDayCash(businessDate, [...must]);
  if (!report) {
    const rows = everyone
      ? all.filter((r) => !r.weekOff || r.declaration)
      : all.filter((r) => r.declaration || r.recon?.expectedCash != null || r.recon?.expectedCard != null);
    return { report, rows: rows.map((r) => ({ ...r, vista: null })), unmatched: [] };
  }
  const lineOf = (userId: string) => report.lines.find((l) => l.userId === userId) ?? null;
  const rows = all
    .filter((r) => must.has(r.userId) || r.declaration)
    .map((r) => ({ ...r, vista: must.has(r.userId) ? lineOf(r.userId) : null }));
  return { report, rows, unmatched: report.lines.filter((l) => l.userId === null) };
}

/* ------------------------------------------------------------------ */
/* When staff can declare                                              */
/* ------------------------------------------------------------------ */

export type { CashWindow };

async function windowOf(userId: string, businessDate: string, now: Date): Promise<CashWindow> {
  const { cashReopenings } = await dataTables();
  const [entry, [reopening]] = await Promise.all([
    getMyShift(userId, businessDate),
    db
      .select({ until: cashReopenings.until })
      .from(cashReopenings)
      .where(and(eq(cashReopenings.userId, userId), eq(cashReopenings.businessDate, businessDate))),
  ]);
  return cashWindow(businessDate, entry, reopening?.until ?? null, now);
}

/**
 * The day someone declares for now: today; or yesterday while yesterday's
 * window is still open past the day's cut-over (a late shift) and they have
 * not declared it yet.
 */
export async function getCashDay(userId: string, now: Date = new Date()): Promise<CashWindow> {
  const { cashDeclarations } = await dataTables();
  const today = getBusinessDate(now);
  // Test mode: anyone can declare today, whatever their shift or roster says.
  if (await isTestMode()) {
    const [entry, skip] = await Promise.all([getMyShift(userId, today), notInVista(userId, today)]);
    const open = cashWindow(today, entry === WEEK_OFF ? null : entry, null, now);
    return { ...open, state: skip ? "NOT_IN_VISTA" : "OPEN", opensAt: null, closesAt: businessDayEnd(today) };
  }
  const yesterday = addDays(today, -1);
  const [late, todays, [declaredLate]] = await Promise.all([
    windowOf(userId, yesterday, now),
    windowOf(userId, today, now),
    db
      .select({ id: cashDeclarations.id })
      .from(cashDeclarations)
      .where(and(eq(cashDeclarations.userId, userId), eq(cashDeclarations.businessDate, yesterday))),
  ]);
  if (late.state === "OPEN" && !declaredLate && !(await notInVista(userId, yesterday))) return late;
  return (await notInVista(userId, today)) ? { ...todays, state: "NOT_IN_VISTA" } : todays;
}

/**
 * The day's Vista report is in and this person is not in it with cash or card,
 * and has not declared: they have nothing to declare.
 */
async function notInVista(userId: string, businessDate: string): Promise<boolean> {
  const { cashDeclarations, cashVistaReports } = await dataTables();
  const [[report], [declared]] = await Promise.all([
    db.select({ lines: cashVistaReports.lines }).from(cashVistaReports).where(eq(cashVistaReports.businessDate, businessDate)),
    db
      .select({ id: cashDeclarations.id })
      .from(cashDeclarations)
      .where(and(eq(cashDeclarations.userId, userId), eq(cashDeclarations.businessDate, businessDate))),
  ]);
  return report !== undefined && !declared && !mustDeclare(linesOf(report.lines)).has(userId);
}

/**
 * For the staff home card: the day they declare for now and its status, any
 * request from the admin waiting for them (on any day), and the latest day the
 * admin locked without their OK that they have not seen yet.
 */
export async function getCashHome(
  userId: string,
): Promise<{ day: CashWindow; status: CashStatus | null; waiting: CashStatus | null; lockedNotice: string | null }> {
  const { cashDeclarations, cashLockNotices } = await dataTables();
  const day = await getCashDay(userId);
  const [rows, [notice]] = await Promise.all([
    db
      .select({ businessDate: cashDeclarations.businessDate, status: cashDeclarations.status })
      .from(cashDeclarations)
      .where(
        and(
          eq(cashDeclarations.userId, userId),
          or(
            eq(cashDeclarations.businessDate, day.businessDate),
            inArray(cashDeclarations.status, ["EDIT_PENDING", "LOCK_PENDING"]),
          ),
        ),
      ),
    db
      .select({ businessDate: cashDeclarations.businessDate })
      .from(cashLockNotices)
      .innerJoin(cashDeclarations, eq(cashDeclarations.id, cashLockNotices.declarationId))
      .where(and(eq(cashLockNotices.userId, userId), isNull(cashLockNotices.seenAt)))
      .orderBy(desc(cashDeclarations.businessDate))
      .limit(1),
  ]);
  return {
    day,
    status: rows.find((r) => r.businessDate === day.businessDate)?.status ?? null,
    waiting: rows.find((r) => r.status === "EDIT_PENDING" || r.status === "LOCK_PENDING")?.status ?? null,
    lockedNotice: notice?.businessDate ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Cash closing history                                                */
/* ------------------------------------------------------------------ */

export type HistoryPerson = { userId: string; fullName: string; username: string; officer: boolean; isActive: boolean };

/**
 * Cash closing history over business days `from`..`to`: every declaration, with
 * its Vista figures. `userId` limits it to one person. `withUndeclared` adds people
 * whose Vista figures were entered but who never declared (the admin's view).
 * Vista figures of days that are not locked come back too: callers that show
 * staff their own history must use them only for locked days.
 */
export async function getCashHistory({
  from,
  to,
  userId,
  withUndeclared = false,
}: {
  from: string;
  to: string;
  userId?: string;
  withUndeclared?: boolean;
}): Promise<{ days: HistoryDay[]; people: HistoryPerson[] }> {
  const { cashDeclarations, cashReconciliations } = await dataTables();
  const inRange = <T extends typeof cashDeclarations | typeof cashReconciliations>(t: T) =>
    and(gte(t.businessDate, from), lte(t.businessDate, to), userId ? eq(t.userId, userId) : undefined);
  const [declared, recons] = await Promise.all([
    db
      .select({
        userId: cashDeclarations.userId,
        businessDate: cashDeclarations.businessDate,
        status: cashDeclarations.status,
        cash: cashDeclarations.cashTotalPaise,
        card: cashDeclarations.cardTotalPaise,
      })
      .from(cashDeclarations)
      .where(inRange(cashDeclarations)),
    db
      .select({
        userId: cashReconciliations.userId,
        businessDate: cashReconciliations.businessDate,
        vistaCash: cashReconciliations.expectedCashPaise,
        vistaCard: cashReconciliations.expectedCardPaise,
      })
      .from(cashReconciliations)
      .where(inRange(cashReconciliations)),
  ]);
  const key = (u: string, d: string) => `${u}|${d}`;
  const vista = new Map(recons.map((r) => [key(r.userId, r.businessDate), r]));
  const days: HistoryDay[] = declared.map((d) => {
    const r = vista.get(key(d.userId, d.businessDate));
    return { ...d, vistaCash: r?.vistaCash ?? null, vistaCard: r?.vistaCard ?? null };
  });
  if (withUndeclared) {
    const seen = new Set(declared.map((d) => key(d.userId, d.businessDate)));
    for (const r of recons) {
      // Only someone Vista says took money: an all-zero line needs no declaration.
      if (seen.has(key(r.userId, r.businessDate)) || (!r.vistaCash && !r.vistaCard)) continue;
      days.push({ userId: r.userId, businessDate: r.businessDate, status: null, cash: 0, card: 0, vistaCash: r.vistaCash, vistaCard: r.vistaCard });
    }
  }
  const ids = [...new Set(days.map((d) => d.userId))];
  const people = ids.length
    ? (
        await db
          .select({ userId: users.id, fullName: users.fullName, username: users.username, role: users.role, isActive: users.isActive })
          .from(users)
          .where(inArray(users.id, ids))
      )
        .filter((p) => declaresCash(p.role))
        .map(({ role, ...p }) => ({ ...p, officer: role === "DUTY_OFFICER" }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName))
    : [];
  const known = new Set(people.map((p) => p.userId));
  return {
    days: days.filter((d) => known.has(d.userId)).sort((a, b) => b.businessDate.localeCompare(a.businessDate)),
    people,
  };
}

/** Everyone who declares cash (for the admin's person filter): active first, by name. */
export async function getCashPeople(): Promise<HistoryPerson[]> {
  const rows = await db
    .select({ userId: users.id, fullName: users.fullName, username: users.username, role: users.role, isActive: users.isActive })
    .from(users)
    .where(isCashAccount());
  return rows
    .map(({ role, ...p }) => ({ ...p, officer: role === "DUTY_OFFICER" }))
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.fullName.localeCompare(b.fullName));
}
