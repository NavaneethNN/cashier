import "server-only";
import { and, asc, desc, eq, inArray, lt, ne } from "drizzle-orm";
import { db } from "@/db";
import { dutyAllocations, users } from "@/db/schema";
import type { AllocationData, StaffMember } from "@/lib/allocation";

export type StoredAllocation = {
  businessDate: string;
  data: AllocationData;
  /** `updatedAt` (ISO): sent back on save to detect concurrent edits. */
  version: string;
  updatedByName: string | null;
};

export async function getAllocation(businessDate: string): Promise<StoredAllocation | null> {
  const [row] = await db
    .select({
      businessDate: dutyAllocations.businessDate,
      data: dutyAllocations.data,
      updatedAt: dutyAllocations.updatedAt,
      updatedByName: users.fullName,
    })
    .from(dutyAllocations)
    .leftJoin(users, eq(users.id, dutyAllocations.updatedBy))
    .where(eq(dutyAllocations.businessDate, businessDate))
    .limit(1);
  return row
    ? { businessDate: row.businessDate, data: row.data as AllocationData, version: row.updatedAt.toISOString(), updatedByName: row.updatedByName }
    : null;
}

/** The most recent allocation before a date (to copy from). */
export async function getPreviousAllocation(businessDate: string): Promise<{ businessDate: string; data: AllocationData } | null> {
  const [row] = await db
    .select({ businessDate: dutyAllocations.businessDate, data: dutyAllocations.data })
    .from(dutyAllocations)
    .where(lt(dutyAllocations.businessDate, businessDate))
    .orderBy(desc(dutyAllocations.businessDate))
    .limit(1);
  return row ? { businessDate: row.businessDate, data: row.data as AllocationData } : null;
}

/** Active TLs and associates, for the allocation board. */
export async function getActiveStaff(): Promise<StaffMember[]> {
  const rows = await db
    .select({ id: users.id, code: users.username, fullName: users.fullName, role: users.role })
    .from(users)
    .where(and(eq(users.isActive, true), ne(users.role, "ADMIN")))
    .orderBy(asc(users.fullName));
  return rows as StaffMember[];
}

/** Names for a set of user ids (also inactive ones, for older allocations and PDFs). */
export async function getNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, ids));
  return new Map(rows.map((r) => [r.id, r.fullName]));
}
