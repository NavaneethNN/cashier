import "server-only";
import { cache } from "react";
import { and, count, eq, max, sql } from "drizzle-orm";
import { db } from "@kg/db";
import { staffShifts, workShifts } from "@kg/db/schema";
import { UserError } from "@kg/core/action";
import { isTestMode } from "@kg/core/test-mode";
import { formatTime } from "@kg/core/dates";
import { countShiftRefusal } from "@/lib/count-shift";
import { closesAt, countShiftClosesAt, isShift, isShiftColor, sortShifts, WEEK_OFF, type WorkShift } from "@/lib/shifts";

/**
 * Every configured shift (archived ones too, for older rosters), in the order
 * of the day. Read once per request (a tiny table): shift hours and windows
 * decide who may enter what, so no server may act on stale settings.
 */
export const getWorkShifts = cache(async (): Promise<WorkShift[]> => {
  const rows = await db.select().from(workShifts);
  return sortShifts(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      shortName: r.shortName,
      startMinute: r.startMinute,
      endMinute: r.endMinute,
      worksAs: isShift(r.worksAs) ? r.worksAs : "MID",
      color: isShiftColor(r.color) ? r.color : "sky",
      isActive: r.isActive,
      cashCloseMinutes: r.cashCloseMinutes,
      stockCloseMinutes: r.stockCloseMinutes,
    })),
  );
});

/** id → shift. */
export async function getShiftMap(): Promise<Map<string, WorkShift>> {
  return new Map((await getWorkShifts()).map((s) => [s.id, s]));
}

/** One person's roster entry on a day: their shift, week off, or nothing set. */
export async function getMyShift(userId: string, businessDate: string): Promise<WorkShift | typeof WEEK_OFF | null> {
  const [[row], map] = await Promise.all([
    db
      .select({ shift: staffShifts.shift })
      .from(staffShifts)
      .where(and(eq(staffShifts.userId, userId), eq(staffShifts.businessDate, businessDate))),
    getShiftMap(),
  ]);
  if (!row) return null;
  return row.shift === WEEK_OFF ? WEEK_OFF : (map.get(row.shift) ?? null);
}

/** How often each shift is on the roster, and the last day (to tell the admin why a shift can only be archived). */
export async function getShiftUsage(): Promise<Record<string, { days: number; last: string | null }>> {
  const rows = await db
    .select({ shift: staffShifts.shift, days: count(), last: max(staffShifts.businessDate) })
    .from(staffShifts)
    .where(sql`${staffShifts.shift} <> ${WEEK_OFF}`)
    .groupBy(staffShifts.shift);
  return Object.fromEntries(rows.map((r) => [r.shift, { days: r.days, last: r.last }]));
}

/**
 * Refuses stock counts, receipts and rejections from someone whose shift's
 * stock window has closed, or for a closing their shift doesn't fill (a Mid
 * shift: the evening closing). The admin can still make changes.
 */
export async function assertStockOpen(
  userId: string,
  businessDate: string,
  countShift?: "MORNING" | "EVENING",
  now: Date = new Date(),
): Promise<void> {
  const [mine, shifts] = await Promise.all([getMyShift(userId, businessDate), getWorkShifts()]);
  // Which closing a shift may fill holds in test mode too (only the time windows are lifted there).
  const refusal = countShift ? countShiftRefusal(mine && mine !== WEEK_OFF ? mine.worksAs : null, countShift) : null;
  if (refusal) throw new UserError(refusal);
  if (await isTestMode()) return;
  if (mine && mine !== WEEK_OFF) {
    const at = closesAt(mine, businessDate, "stock");
    if (at && now > at) {
      throw new UserError(`Stock entry for your ${mine.name} shift closed at ${formatTime(at)}. Ask the admin if something needs to change.`);
    }
  }
  // The closing being written has its own window too: once every shift that counts it has
  // closed its stock entry, staff from another shift can no longer change it.
  if (countShift) {
    const at = countShiftClosesAt(shifts, countShift, businessDate);
    if (at && now > at) {
      const label = countShift === "MORNING" ? "morning" : "evening";
      throw new UserError(`The ${label} closing closed at ${formatTime(at)}. Ask the admin if something needs to change.`);
    }
  }
}

/** Everyone's shift on a day, as configured (people on week off or without a shift are left out). */
export async function getRosterShifts(businessDate: string): Promise<Record<string, WorkShift>> {
  const [rows, map] = await Promise.all([
    db.select({ userId: staffShifts.userId, shift: staffShifts.shift }).from(staffShifts).where(eq(staffShifts.businessDate, businessDate)),
    getShiftMap(),
  ]);
  return Object.fromEntries(rows.flatMap((r) => (map.has(r.shift) ? [[r.userId, map.get(r.shift)!] as const] : [])));
}

/** Whether a person's roster shift may fill this closing (the live counting API's check). */
export async function mayFillCountShift(userId: string, businessDate: string, countShift: "MORNING" | "EVENING"): Promise<boolean> {
  const mine = await getMyShift(userId, businessDate);
  return countShiftRefusal(mine && mine !== WEEK_OFF ? mine.worksAs : null, countShift) === null;
}
