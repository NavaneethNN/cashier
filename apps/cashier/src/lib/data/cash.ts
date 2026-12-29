import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, exists, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db, type Tx } from "@kg/db";
import { dataTables, isTestMode } from "@kg/core/test-mode";
import { appSettings, cashReconciliations, roles, users } from "@kg/db/schema";
import { type CashStatus, fullCounts, STAFF_CASH_HISTORY_DAYS } from "@kg/core/cash";
import { addDays, getBusinessDate } from "@kg/core/dates";
import { type CashWindow, cashWindow, noCashSectionWindow, notInRoleWindow } from "@/lib/cash-window";
import { businessDayEnd, WEEK_OFF, type WorkShift } from "@/lib/shifts";
import { getRoster } from "./allocation";
import { getSectionPeople } from "./roster";
import { getSections } from "./sections";
import { getMyShift, getShiftMap } from "./shifts";
import type { VoucherStatus } from "@kg/core/vouchers";
import { linesOf, mustDeclare, type VistaReportLine, type VistaReportView } from "@/lib/vista-cash";
import type { HistoryDay } from "@/lib/cash-history";
import { declaresCash, isCashAccount } from "./staff-filter";
import type { Session } from "@/lib/auth/dal";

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

/* Admin → Settings: voucher photo */

export const VOUCHER_PHOTO_KEY = "voucher_photo";

/** A person's photos never put on a voucher: neither on one now, nor replaced on one after a rejection. */
export async function unusedPhotosOf(userId: string) {
  const { cashVoucherPhotos, cashVouchers } = await dataTables();
  return and(
    eq(cashVoucherPhotos.uploadedBy, userId),
    sql`NOT EXISTS (SELECT 1 FROM ${cashVouchers} v WHERE v.photo_id = ${cashVoucherPhotos.id} OR v.previous_photo_ids @> jsonb_build_array((${cashVoucherPhotos.id})::text))`,
  );
}

/** Which of these photos the person may put on a voucher: each photo is used once. */
export async function usablePhotos(userId: string, ids: string[], executor: typeof db | Tx = db): Promise<Set<string>> {
  const { cashVoucherPhotos } = await dataTables();
  const rows = await executor
    .select({ id: cashVoucherPhotos.id })
    .from(cashVoucherPhotos)
    .where(and(inArray(cashVoucherPhotos.id, ids), await unusedPhotosOf(userId)));
  return new Set(rows.map((r) => r.id));
}

export type VoucherPhotoSetting = { enabled: boolean; since: string | null; byName: string | null };

/**
 * Must each voucher have a live photo? Off (the default, also before it was ever set): staff
 * describe each voucher instead, and the duty officer checks it from the description. On: the
 * camera screen comes back. Vouchers already made keep what they have. Read once per request.
 */
export const getVoucherPhotoSetting = cache(async (): Promise<VoucherPhotoSetting> => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, VOUCHER_PHOTO_KEY));
  const v = (row?.value ?? {}) as Partial<VoucherPhotoSetting>;
  const since = typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null;
  return { enabled: v.enabled === true, since, byName: typeof v.byName === "string" ? v.byName : null };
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

/** A voucher as staff and the duty officer see it. The photo (if any) is fetched separately by its id. */
export type VoucherView = {
  id: string;
  amount: number;
  status: VoucherStatus;
  note: string | null;
  /** Null when it was made while voucher photos were off. */
  photoId: string | null;
  /** What it is for, as typed. */
  description: string | null;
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
        description: cashVouchers.description,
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
          description: v.description,
          previousPhotoIds: v.previousPhotoIds ?? [],
          verifiedBy: v.verifiedBy,
          verifiedAt: v.verifiedAt,
          createdAt: v.createdAt,
        })),
      counts: fullCounts(lines.filter((l) => l.declarationId === r.id).map((l) => ({ denomination: l.denominationPaise, count: l.count }))),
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
  /** Not on the Duty Roster by their role (declares cash like staff, at any time of the day). */
  officer: boolean;
  /** Their role's name. */
  roleName: string;
  /** The signed-in person's own record: someone else reconciles and locks it (set by the admin page). */
  own?: boolean;
  /** Roster shift that day; null when not on the roster (declared anyway). */
  shift: WorkShift | null;
  /** When this person can declare (for someone who has not yet). */
  window: CashWindow;
  /** In a section with no cash that day (the Kitchen): nothing to declare unless Vista shows them billing. */
  noCash: boolean;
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
  const [noCash, roster, shiftMap, declarations, recons, reopenings] = await Promise.all([
    getNoCashPeople(businessDate),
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
    .select({ id: users.id, fullName: users.fullName, username: users.username, roleName: roles.name, onRoster: roles.onRoster, declaresCash })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(inArray(users.id, ids));
  const declarationOf = new Map(declarations.map((d) => [d.userId, d]));
  return (
    people
      // Someone whose role doesn't declare cash is listed for the days they billed in Vista, and with records they already have.
      .filter((p) => p.declaresCash || alsoIds.includes(p.id) || declarationOf.has(p.id) || recons.some((r) => r.userId === p.id))
      .map((p) => {
        const r = recons.find((x) => x.userId === p.id);
        return {
          userId: p.id,
          fullName: p.fullName,
          username: p.username,
          officer: !p.onRoster,
          roleName: p.roleName,
          noCash: noCash.has(p.id),
          shift: shifts.get(p.id) ?? null,
          weekOff: roster[p.id] === WEEK_OFF,
          window: cashWindow(
            businessDate,
            roster[p.id] === WEEK_OFF ? WEEK_OFF : (shifts.get(p.id) ?? null),
            reopenings.find((x) => x.userId === p.id)?.until ?? null,
          ),
          declaration: declarationOf.get(p.id) ?? null,
          recon: r ? reconOf(r) : null,
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName))
  );
}

/* ------------------------------------------------------------------ */
/* Vista's shift summary: who must declare                             */
/* ------------------------------------------------------------------ */

/** The Cashier Shift Summary the admin saved for a date, or null. */
async function getVistaReport(businessDate: string): Promise<VistaReportView | null> {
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
      ? all.filter((r) => (!r.weekOff && !r.noCash) || r.declaration || r.recon?.expectedCash != null || r.recon?.expectedCard != null)
      : all.filter((r) => r.declaration || r.recon?.expectedCash != null || r.recon?.expectedCard != null);
    return { report, rows: rows.map((r) => ({ ...r, vista: null })), unmatched: [] };
  }
  const lineOf = (userId: string) => report.lines.find((l) => l.userId === userId) ?? null;
  const rows = all.filter((r) => must.has(r.userId) || r.declaration).map((r) => ({ ...r, vista: must.has(r.userId) ? lineOf(r.userId) : null }));
  return { report, rows, unmatched: report.lines.filter((l) => l.userId === null) };
}

/* ------------------------------------------------------------------ */
/* When staff can declare                                              */
/* ------------------------------------------------------------------ */

export type { CashWindow };

type Person = Pick<Session, "userId" | "access">;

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
 * not declared it yet. For a role that doesn't declare cash, only a day Vista shows them billing.
 */
export async function getCashDay({ userId, access }: Person, now: Date = new Date()): Promise<CashWindow> {
  const { cashDeclarations } = await dataTables();
  const today = getBusinessDate(now);
  // Test mode: anyone can declare today, whatever their shift or roster says.
  if (await isTestMode()) {
    const [entry, skip] = await Promise.all([getMyShift(userId, today), notInVista(userId, today)]);
    const open = cashWindow(today, entry === WEEK_OFF ? null : entry, null, now);
    if (!access.declaresCash && !(await billedInVista(userId, today)) && !(await hasDeclared(userId, today))) return { ...open, state: "NOT_IN_ROLE" };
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
  const settled = async (w: CashWindow): Promise<CashWindow> => {
    if (!access.declaresCash) {
      const [declared, billed] = await Promise.all([hasDeclared(userId, w.businessDate), billedInVista(userId, w.businessDate)]);
      return declared ? w : notInRoleWindow(w, billed, now);
    }
    if (await notInVista(userId, w.businessDate)) return { ...w, state: "NOT_IN_VISTA" };
    if (!(await getNoCashPeople(w.businessDate)).has(userId)) return w;
    const [declared, billed] = await Promise.all([hasDeclared(userId, w.businessDate), billedInVista(userId, w.businessDate)]);
    return declared ? w : noCashSectionWindow(w, billed, now);
  };
  // Yesterday's business day is over: a closed window there cannot open again without the admin.
  if (late.state === "OPEN" && !declaredLate) {
    const yesterdays = await settled(late);
    if (yesterdays.state === "OPEN") return yesterdays;
  }
  return settled(todays);
}

/**
 * People rostered that day only in sections with no cash (Admin → Sections; the Kitchen). Empty in
 * test mode, which lifts the section rules. Someone with no section set yet is not included.
 */
export const getNoCashPeople = cache(async (businessDate: string): Promise<Set<string>> => {
  const sections = await getSections();
  if (sections.every((s) => s.declaresCash) || (await isTestMode())) return new Set();
  const people = await getSectionPeople(businessDate);
  const cash = new Set(sections.filter((s) => s.declaresCash).flatMap((s) => people.get(s.id) ?? []));
  return new Set(
    sections
      .filter((s) => !s.declaresCash)
      .flatMap((s) => people.get(s.id) ?? [])
      .filter((id) => !cash.has(id)),
  );
});

async function hasDeclared(userId: string, businessDate: string): Promise<boolean> {
  const { cashDeclarations } = await dataTables();
  const [row] = await db
    .select({ id: cashDeclarations.id })
    .from(cashDeclarations)
    .where(and(eq(cashDeclarations.userId, userId), eq(cashDeclarations.businessDate, businessDate)));
  return row !== undefined;
}

/** Vista says this person took cash or card that day: they are in the day's report, or their figures were typed in. */
export async function billedInVista(userId: string, businessDate: string): Promise<boolean> {
  const { cashReconciliations, cashVistaReports } = await dataTables();
  const [[report], [recon]] = await Promise.all([
    db.select({ lines: cashVistaReports.lines }).from(cashVistaReports).where(eq(cashVistaReports.businessDate, businessDate)),
    db
      .select({ cash: cashReconciliations.expectedCashPaise, card: cashReconciliations.expectedCardPaise })
      .from(cashReconciliations)
      .where(and(eq(cashReconciliations.userId, userId), eq(cashReconciliations.businessDate, businessDate))),
  ]);
  return (report !== undefined && mustDeclare(linesOf(report.lines)).has(userId)) || Boolean(recon?.cash || recon?.card);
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
 * Whether someone has a reason to open their own cash page: their role declares cash, Vista shows
 * them billing, or something about an earlier declaration still waits for them.
 */
export const hasOwnCash = (person: Person, home: CashHome) =>
  person.access.declaresCash ||
  home.day.state !== "NOT_IN_ROLE" ||
  home.status !== null ||
  home.waiting !== null ||
  home.lockedNotice !== null ||
  home.rejectedVoucher;

export type CashHome = {
  day: CashWindow;
  status: CashStatus | null;
  waiting: CashStatus | null;
  lockedNotice: string | null;
  /** A voucher of theirs was rejected and can still be corrected and sent again. */
  rejectedVoucher: boolean;
};

/**
 * For the staff home card: the day they declare for now and its status, any
 * request from the admin waiting for them (on any day), and the latest day the
 * admin locked without their OK that they have not seen yet.
 */
export async function getCashHome(person: Person): Promise<CashHome> {
  const { userId } = person;
  const { cashDeclarations, cashLockNotices, cashVouchers } = await dataTables();
  const day = await getCashDay(person);
  const [rows, [notice], [rejected]] = await Promise.all([
    db
      .select({ businessDate: cashDeclarations.businessDate, status: cashDeclarations.status })
      .from(cashDeclarations)
      .where(
        and(
          eq(cashDeclarations.userId, userId),
          or(eq(cashDeclarations.businessDate, day.businessDate), inArray(cashDeclarations.status, ["EDIT_PENDING", "LOCK_PENDING"])),
        ),
      ),
    db
      .select({ businessDate: cashDeclarations.businessDate })
      .from(cashLockNotices)
      .innerJoin(cashDeclarations, eq(cashDeclarations.id, cashLockNotices.declarationId))
      .where(and(eq(cashLockNotices.userId, userId), isNull(cashLockNotices.seenAt)))
      .orderBy(desc(cashDeclarations.businessDate))
      .limit(1),
    db
      .select({ id: cashVouchers.id })
      .from(cashVouchers)
      .innerJoin(cashDeclarations, eq(cashDeclarations.id, cashVouchers.declarationId))
      .where(and(eq(cashVouchers.userId, userId), eq(cashVouchers.status, "REJECTED"), eq(cashDeclarations.status, "SUBMITTED")))
      .limit(1),
  ]);
  return {
    rejectedVoucher: rejected !== undefined,
    day,
    status: rows.find((r) => r.businessDate === day.businessDate)?.status ?? null,
    waiting: rows.find((r) => r.status === "EDIT_PENDING" || r.status === "LOCK_PENDING")?.status ?? null,
    lockedNotice: notice?.businessDate ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Cash closing history                                                */
/* ------------------------------------------------------------------ */

export type HistoryPerson = { userId: string; fullName: string; username: string; roleName: string; isActive: boolean };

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
          .select({ userId: users.id, fullName: users.fullName, username: users.username, isActive: users.isActive, roleName: roles.name })
          .from(users)
          .innerJoin(roles, eq(roles.id, users.roleId))
          .where(inArray(users.id, ids))
      ).sort((a, b) => a.fullName.localeCompare(b.fullName))
    : [];
  const known = new Set(people.map((p) => p.userId));
  return {
    days: days.filter((d) => known.has(d.userId)).sort((a, b) => b.businessDate.localeCompare(a.businessDate)),
    people,
  };
}

/** Everyone who declares cash or has declared it before (for the admin's person filter): active first, by name. */
export async function getCashPeople(): Promise<HistoryPerson[]> {
  const { cashDeclarations } = await dataTables();
  const rows = await db
    .select({ userId: users.id, fullName: users.fullName, username: users.username, isActive: users.isActive, roleName: roles.name })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(
      or(
        isCashAccount(),
        exists(
          db
            .select({ one: sql`1` })
            .from(cashDeclarations)
            .where(eq(cashDeclarations.userId, users.id)),
        ),
      ),
    );
  return rows.sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.fullName.localeCompare(b.fullName));
}
