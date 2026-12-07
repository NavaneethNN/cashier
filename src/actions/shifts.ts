"use server";

import { and, desc, eq, lt, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@/db";
import { auditLogs, staffShifts, users } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { assertAdmin } from "@/lib/auth/dal";
import { addDays, getBusinessDate } from "@/lib/dates";
import { SHIFT_IDS } from "@/lib/shifts";
import { isoDateSchema, uuidSchema } from "@/lib/validation";

/** Same window as the duty sheets. */
const PAST_DAYS = 1;
const FUTURE_DAYS = 14;

function checkDate(date: string) {
  const today = getBusinessDate();
  if (date < addDays(today, -PAST_DAYS) || date > addDays(today, FUTURE_DAYS)) {
    throw new UserError("Shifts can be set from yesterday up to two weeks ahead.");
  }
}

/** One audit entry per admin per day every 10 minutes (each tap saves). */
const auditShifts = (userId: string, date: string) =>
  db.execute(sql`
    INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, new_value)
    SELECT ${userId}::uuid, 'SHIFTS_UPDATED', 'shift', ${date}, ${JSON.stringify({ businessDate: date })}::jsonb
    WHERE NOT EXISTS (
      SELECT 1 FROM ${auditLogs} l
      WHERE l.action = 'SHIFTS_UPDATED' AND l.entity_id = ${date} AND l.user_id = ${userId}
        AND l.created_at > now() - interval '10 minutes')
  `);

const setSchema = z.object({ businessDate: isoDateSchema, userId: uuidSchema, shift: z.enum(SHIFT_IDS as [string, ...string[]]).nullable() });

/** The admin (duty officer) sets or clears one person's shift for a day. */
export async function setShift(input: z.input<typeof setSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const parsed = setSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid shift.");
    const { businessDate, userId, shift } = parsed.data;
    checkDate(businessDate);
    const [person] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId), ne(users.role, "ADMIN")));
    if (!person) throw new UserError("Staff member not found.");
    await atomic([
      shift === null
        ? db.delete(staffShifts).where(and(eq(staffShifts.businessDate, businessDate), eq(staffShifts.userId, userId)))
        : db
            .insert(staffShifts)
            .values({ businessDate, userId, shift: shift as (typeof SHIFT_IDS)[number], updatedBy: session.userId })
            .onConflictDoUpdate({
              target: [staffShifts.businessDate, staffShifts.userId],
              set: { shift: shift as (typeof SHIFT_IDS)[number], updatedBy: session.userId, updatedAt: new Date() },
            }),
      auditShifts(session.userId, businessDate),
    ]);
    return { ok: true };
  });
}

const copySchema = z.object({ businessDate: isoDateSchema });

/** Fills the day's unset shifts from the latest earlier day that has shifts (active staff only). */
export async function copyShifts(input: z.input<typeof copySchema>): Promise<ActionResult<{ copied: number; from: string | null }>> {
  return runAction(async () => {
    const session = await assertAdmin();
    const parsed = copySchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid date.");
    const { businessDate } = parsed.data;
    checkDate(businessDate);
    const [latest] = await db
      .select({ d: staffShifts.businessDate })
      .from(staffShifts)
      .where(lt(staffShifts.businessDate, businessDate))
      .orderBy(desc(staffShifts.businessDate))
      .limit(1);
    if (!latest) throw new UserError("No earlier day has shifts to copy.");
    const result = await db.execute(sql`
      INSERT INTO ${staffShifts} (business_date, user_id, shift, updated_by)
      SELECT ${businessDate}::date, s.user_id, s.shift, ${session.userId}::uuid
      FROM ${staffShifts} s JOIN ${users} u ON u.id = s.user_id AND u.is_active
      WHERE s.business_date = ${latest.d}
      ON CONFLICT (business_date, user_id) DO NOTHING
      RETURNING user_id
    `);
    await auditShifts(session.userId, businessDate);
    refresh();
    return { ok: true, data: { copied: (result as { rows?: unknown[] }).rows?.length ?? 0, from: latest.d } };
  });
}
