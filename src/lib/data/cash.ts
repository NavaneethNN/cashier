import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, exists, gte, inArray, isNull, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { dataTables, isTestMode } from "@/lib/data/mode";
import { appSettings, cashReconciliations, users } from "@/db/schema";
import { type CashStatus, fullCounts, STAFF_CASH_HISTORY_DAYS } from "@/lib/cash";
import { addDays, getBusinessDate } from "@/lib/dates";
import { type CashWindow, cashWindow } from "@/lib/cash-window";
import { businessDayEnd, WEEK_OFF, type WorkShift } from "@/lib/shifts";
import { getRoster } from "./allocation";
import { getMyShift, getShiftMap } from "./shifts";
import { isStaffRole } from "@/lib/roles";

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
  /** Notes + coins + change cash. */
  cash: number;
  card: number;
  /** Change cash handed to an evening person (part of `cash`). */
  change: number;
  counts: Record<number, number>;
  submittedAt: Date;
  version: number;
  pending: CashRequestView | null;
  /** Locked by the admin without the staff member's OK: when they were told, and when they pressed OK. */
  notice: { createdAt: Date; seenAt: Date | null } | null;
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
  const { cashDeclarations, cashDeclarationDenominations, cashRequests, cashLockNotices } = await dataTables();
  const rows = await db
    .select()
    .from(cashDeclarations)
    .where(where)
    .orderBy(order === "desc" ? desc(cashDeclarations.businessDate) : asc(cashDeclarations.businessDate));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [lines, pending, notices] = await Promise.all([
    db.select().from(cashDeclarationDenominations).where(inArray(cashDeclarationDenominations.declarationId, ids)),
    db
      .select()
      .from(cashRequests)
      .where(and(inArray(cashRequests.declarationId, ids), eq(cashRequests.status, "PENDING"))),
    db.select().from(cashLockNotices).where(inArray(cashLockNotices.declarationId, ids)),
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
};

/**
 * One row per person expected to declare on a day (everyone with a working
 * roster shift, i.e. not on week off), plus anyone else who declared.
 */
export async function getDayCash(businessDate: string): Promise<AdminCashRow[]> {
  const { cashDeclarations, cashReconciliations, cashReopenings } = await dataTables();
  const [roster, shiftMap, declarations, recons, reopenings] = await Promise.all([
    getRoster(businessDate),
    getShiftMap(),
    load(eq(cashDeclarations.businessDate, businessDate)),
    db.select().from(cashReconciliations).where(eq(cashReconciliations.businessDate, businessDate)),
    db.select().from(cashReopenings).where(eq(cashReopenings.businessDate, businessDate)),
  ]);
  const shifts = new Map(Object.entries(roster).flatMap(([userId, id]) => (shiftMap.has(id) ? [[userId, shiftMap.get(id)!] as const] : [])));
  const ids = [...new Set([...shifts.keys(), ...declarations.map((d) => d.userId), ...recons.map((r) => r.userId)])];
  if (ids.length === 0) return [];
  const people = await db
    .select({ id: users.id, fullName: users.fullName, username: users.username, role: users.role })
    .from(users)
    .where(inArray(users.id, ids));
  return people
    .filter((p) => isStaffRole(p.role))
    .map((p) => {
      const r = recons.find((x) => x.userId === p.id);
      return {
        userId: p.id,
        fullName: p.fullName,
        username: p.username,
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
    const entry = await getMyShift(userId, today);
    return { ...cashWindow(today, entry === WEEK_OFF ? null : entry, null, now), state: "OPEN", opensAt: null, closesAt: businessDayEnd(today) };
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
  return late.state === "OPEN" && !declaredLate ? late : todays;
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
