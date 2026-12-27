import "server-only";
import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import { db } from "@kg/db";
import { dutyAllocations, staffDayTeams, staffShifts, users } from "@kg/db/schema";
import type { AllocationData, StaffMember } from "@/lib/allocation";
import { type RosterEntry, type Shift } from "@/lib/shifts";
import { getShiftMap } from "./shifts";
import { isStaffAccount, staffRank } from "@/lib/data/staff-filter";

export type StoredAllocation = {
  businessDate: string;
  sheetId: string;
  data: AllocationData;
  /** `updatedAt` (ISO): sent back on save to detect concurrent edits. */
  version: string;
  updatedByName: string | null;
};

const selectStored = {
  businessDate: dutyAllocations.businessDate,
  sheetId: dutyAllocations.sectionId,
  data: dutyAllocations.data,
  updatedAt: dutyAllocations.updatedAt,
  updatedByName: users.fullName,
};
type Row = { businessDate: string; sheetId: string; data: unknown; updatedAt: Date; updatedByName: string | null };
const toStored = (row: Row): StoredAllocation => ({
  businessDate: row.businessDate,
  sheetId: row.sheetId,
  data: row.data as AllocationData,
  version: row.updatedAt.toISOString(),
  updatedByName: row.updatedByName,
});

/** One team's sheet for a day. */
export async function getAllocation(businessDate: string, sheetId: string): Promise<StoredAllocation | null> {
  const [row] = await db
    .select(selectStored)
    .from(dutyAllocations)
    .leftJoin(users, eq(users.id, dutyAllocations.updatedBy))
    .where(and(eq(dutyAllocations.businessDate, businessDate), eq(dutyAllocations.sectionId, sheetId)))
    .limit(1);
  return row ? toStored(row) : null;
}

/** Every team's sheet for a day. */
export async function getDayAllocations(businessDate: string): Promise<StoredAllocation[]> {
  const rows = await db
    .select(selectStored)
    .from(dutyAllocations)
    .leftJoin(users, eq(users.id, dutyAllocations.updatedBy))
    .where(eq(dutyAllocations.businessDate, businessDate));
  return rows.map(toStored);
}

/** A team's earlier sheets, newest first (yesterday's for the rotation rules, older ones for fairness). */
export async function getRecentAllocations(
  businessDate: string,
  sheetId: string,
  limit = 14,
): Promise<{ businessDate: string; data: AllocationData }[]> {
  const rows = await db
    .select({ businessDate: dutyAllocations.businessDate, data: dutyAllocations.data })
    .from(dutyAllocations)
    .where(and(lt(dutyAllocations.businessDate, businessDate), eq(dutyAllocations.sectionId, sheetId)))
    .orderBy(desc(dutyAllocations.businessDate))
    .limit(limit);
  return rows.map((r) => ({ businessDate: r.businessDate, data: r.data as AllocationData }));
}

/** Active TLs and associates. */
export async function getActiveStaff(): Promise<StaffMember[]> {
  const rows = await db
    .select({ id: users.id, code: users.username, fullName: users.fullName, role: staffRank })
    .from(users)
    .where(and(eq(users.isActive, true), isStaffAccount()))
    .orderBy(asc(users.fullName));
  return rows as StaffMember[];
}

/** Team section ids (Lobby and/or Gold) of everyone on a day, from the daily roster. */
export async function getStaffTeams(businessDate: string): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ userId: staffDayTeams.userId, sectionId: staffDayTeams.sectionId })
    .from(staffDayTeams)
    .where(eq(staffDayTeams.businessDate, businessDate));
  const map = new Map<string, string[]>();
  for (const r of rows) map.set(r.userId, [...(map.get(r.userId) ?? []), r.sectionId]);
  return map;
}

/** Team section ids of one person on a day. */
export async function getTeamsOf(userId: string, businessDate: string): Promise<string[]> {
  const rows = await db
    .select({ sectionId: staffDayTeams.sectionId })
    .from(staffDayTeams)
    .where(and(eq(staffDayTeams.userId, userId), eq(staffDayTeams.businessDate, businessDate)));
  return rows.map((r) => r.sectionId);
}

/** Everyone's roster entry on a day (a shift or week off), set by the admin. */
export async function getRoster(businessDate: string): Promise<Record<string, RosterEntry>> {
  const rows = await db.select({ userId: staffShifts.userId, shift: staffShifts.shift }).from(staffShifts).where(eq(staffShifts.businessDate, businessDate));
  return Object.fromEntries(rows.map((r) => [r.userId, r.shift]));
}

/**
 * What everyone's shift works as on a day (Morning / Mid / Evening), for duty
 * allocation. People on week off are left out.
 */
export async function getShifts(businessDate: string): Promise<Record<string, Shift>> {
  const [roster, shifts] = await Promise.all([getRoster(businessDate), getShiftMap()]);
  return Object.fromEntries(
    Object.entries(roster).flatMap(([userId, id]) => {
      const s = shifts.get(id);
      return s ? [[userId, s.worksAs] as const] : [];
    }),
  );
}

/** Names for a set of user ids (also inactive ones, for older allocations and PDFs). */
export async function getNames(ids: string[]): Promise<Map<string, string>> {
  return new Map([...(await getPeople(ids))].map(([id, p]) => [id, p.fullName]));
}

/** Names and roles for a set of user ids. */
export async function getPeople(ids: string[]): Promise<Map<string, { fullName: string; role: string }>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select({ id: users.id, fullName: users.fullName, role: staffRank }).from(users).where(inArray(users.id, ids));
  return new Map(rows.map((r) => [r.id, { fullName: r.fullName, role: r.role }]));
}
