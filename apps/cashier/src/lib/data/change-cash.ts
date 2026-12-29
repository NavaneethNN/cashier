import "server-only";
import { and, desc, eq, gte, inArray, isNull, ne, or, type SQL } from "drizzle-orm";
import { cache } from "react";
import { db } from "@kg/db";
import { appSettings, users } from "@kg/db/schema";
import { STAFF_CASH_HISTORY_DAYS } from "@kg/core/cash";
import { canReceiveChange, type HandoverStatus } from "@/lib/change-cash";
import { addDays, getBusinessDate } from "@kg/core/dates";
import { dataTables } from "@kg/core/test-mode";
import { getNoCashPeople } from "./cash";
import { getRosterShifts } from "./shifts";
import { isCashAccount, isStaffAccount } from "@/lib/data/staff-filter";

export const CHANGE_CASH_KEY = "change_cash";

export type ChangeCashSetting = { enabled: boolean; since: string | null; byName: string | null };

/**
 * Admin → Settings: is change cash in use? Off (the default, also before it was ever set): nobody
 * starts a new handover (the Change cash field is gone from the cash form, and a rejected one can
 * only be put back in the giver's own cash). Handovers already under way can still be answered,
 * returned and accepted, so no cash is left stuck. Read once per request.
 */
export const getChangeCashSetting = cache(async (): Promise<ChangeCashSetting> => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, CHANGE_CASH_KEY));
  const v = (row?.value ?? {}) as Partial<ChangeCashSetting>;
  const since = typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null;
  return { enabled: v.enabled === true, since, byName: typeof v.byName === "string" ? v.byName : null };
});

export type HandoverPerson = { id: string; fullName: string; username: string };

export type HandoverView = {
  id: string;
  declarationId: string;
  businessDate: string;
  from: HandoverPerson;
  to: HandoverPerson;
  amount: number;
  status: HandoverStatus;
  rejectNote: string | null;
  returned: number | null;
  adminNote: string | null;
  createdAt: Date;
  respondedAt: Date | null;
  returnedAt: Date | null;
  confirmedAt: Date | null;
  giverSeenAt: Date | null;
};

/**
 * Someone the change cash can be handed to: any active person on the roster who
 * declares cash, of any section. `shiftName` is their roster shift that day (null when the roster
 * has none); `evening` is true when that shift works as Evening.
 */
export type Receiver = HandoverPerson & { shiftName: string | null; evening: boolean };

/**
 * Who a giver can hand change cash to on a day: every active person on
 * the roster who declares cash (any section, any shift), never themselves, and never someone
 * rostered that day only in a section with no cash (the Kitchen): they declare no cash, so
 * could not close it and return the change. People on an
 * Evening shift that day come first, then everyone else, each by name.
 *
 * (It used to list only people rostered on an Evening shift. The roster often
 * has one Evening person or none, so the list showed a single name.)
 */
export async function getChangeReceivers(giverId: string, businessDate: string): Promise<Receiver[]> {
  const [shifts, noCash, people] = await Promise.all([
    getRosterShifts(businessDate),
    getNoCashPeople(businessDate),
    db
      .select({ id: users.id, fullName: users.fullName, username: users.username })
      .from(users)
      .where(and(eq(users.isActive, true), isStaffAccount(), isCashAccount(), ne(users.id, giverId))),
  ]);
  return people
    .filter((p) => !noCash.has(p.id))
    .map((p) => ({
      id: p.id,
      fullName: p.fullName,
      username: p.username,
      shiftName: shifts[p.id]?.name ?? null,
      evening: canReceiveChange(shifts[p.id]?.worksAs),
    }))
    .sort((a, b) => Number(b.evening) - Number(a.evening) || a.fullName.localeCompare(b.fullName));
}

async function load(where: SQL | undefined): Promise<HandoverView[]> {
  const { cashHandovers } = await dataTables();
  const rows = await db.select().from(cashHandovers).where(where).orderBy(desc(cashHandovers.businessDate), desc(cashHandovers.createdAt));
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.flatMap((r) => [r.fromUserId, r.toUserId]))];
  const people = new Map(
    (await db.select({ id: users.id, fullName: users.fullName, username: users.username }).from(users).where(inArray(users.id, ids))).map((p) => [p.id, p]),
  );
  const person = (id: string): HandoverPerson => people.get(id) ?? { id, fullName: "Unknown", username: "" };
  return rows.map((r) => ({
    id: r.id,
    declarationId: r.declarationId,
    businessDate: r.businessDate,
    from: person(r.fromUserId),
    to: person(r.toUserId),
    amount: r.amountPaise,
    status: r.status as HandoverStatus,
    rejectNote: r.rejectNote,
    returned: r.returnedPaise,
    adminNote: r.adminNote,
    createdAt: r.createdAt,
    respondedAt: r.respondedAt,
    returnedAt: r.returnedAt,
    confirmedAt: r.confirmedAt,
    giverSeenAt: r.giverSeenAt,
  }));
}

/**
 * The handovers a staff member gave or received, newest first: the last 60 days,
 * plus any older one that is not finished (not confirmed, or confirmed but not yet seen).
 */
export async function getMyHandovers(userId: string): Promise<{ given: HandoverView[]; received: HandoverView[] }> {
  const { cashHandovers } = await dataTables();
  const since = addDays(getBusinessDate(), -STAFF_CASH_HISTORY_DAYS);
  const all = await load(
    and(
      or(eq(cashHandovers.fromUserId, userId), eq(cashHandovers.toUserId, userId)),
      or(gte(cashHandovers.businessDate, since), ne(cashHandovers.status, "CONFIRMED"), isNull(cashHandovers.giverSeenAt)),
    ),
  );
  return { given: all.filter((h) => h.from.id === userId), received: all.filter((h) => h.to.id === userId) };
}

/** Every handover of a business day, for the admin. */
export async function getDayHandovers(businessDate: string): Promise<HandoverView[]> {
  const { cashHandovers } = await dataTables();
  return load(eq(cashHandovers.businessDate, businessDate));
}

/**
 * For the staff home card: handovers waiting for this person to act, on any
 * day. `toAnswer`: change cash sent to them; `toReturn`: held by them (to
 * return with Cash closed); `rejected`: theirs, rejected; `closed`: theirs,
 * closed by the admin and not yet seen.
 */
export async function getHandoverHome(userId: string): Promise<{ toAnswer: number; toReturn: number; rejected: number; closed: number }> {
  const { cashHandovers } = await dataTables();
  const rows = await db
    .select({
      from: cashHandovers.fromUserId,
      to: cashHandovers.toUserId,
      status: cashHandovers.status,
      seen: cashHandovers.giverSeenAt,
      declarationId: cashHandovers.declarationId,
      amount: cashHandovers.amountPaise,
    })
    .from(cashHandovers)
    .where(
      or(
        and(eq(cashHandovers.toUserId, userId), inArray(cashHandovers.status, ["PENDING", "ACCEPTED"])),
        and(
          eq(cashHandovers.fromUserId, userId),
          or(eq(cashHandovers.status, "REJECTED"), and(eq(cashHandovers.status, "CONFIRMED"), isNull(cashHandovers.giverSeenAt))),
        ),
      ),
    );
  const rejected = await openRejections(
    userId,
    rows.filter((r) => r.from === userId && r.status === "REJECTED"),
  );
  return {
    toAnswer: rows.filter((r) => r.to === userId && r.status === "PENDING").length,
    toReturn: rows.filter((r) => r.to === userId && r.status === "ACCEPTED").length,
    rejected,
    closed: rows.filter((r) => r.from === userId && r.status === "CONFIRMED").length,
  };
}

/**
 * Rejected handovers the giver still has to deal with: their declaration
 * still holds the change cash and nothing else is under way for it.
 */
async function openRejections(userId: string, rejected: { declarationId: string; amount: number }[]): Promise<number> {
  if (rejected.length === 0) return 0;
  const { cashHandovers, cashDeclarations } = await dataTables();
  const ids = [...new Set(rejected.map((r) => r.declarationId))];
  const [decls, active] = await Promise.all([
    db.select({ id: cashDeclarations.id, change: cashDeclarations.changeOutPaise }).from(cashDeclarations).where(inArray(cashDeclarations.id, ids)),
    db
      .select({ declarationId: cashHandovers.declarationId })
      .from(cashHandovers)
      .where(and(inArray(cashHandovers.declarationId, ids), ne(cashHandovers.status, "REJECTED"), eq(cashHandovers.fromUserId, userId))),
  ]);
  return decls.filter((d) => d.change > 0 && !active.some((a) => a.declarationId === d.id)).length;
}
