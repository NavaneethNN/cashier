"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { atomic, db } from "@/db";
import { auditLogs, dutyAllocations, sectionAssignments, sections, users } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { countersBySection, sanitizeAllocation } from "@/lib/allocation";
import { assertAllocator } from "@/lib/auth/dal";
import { addDays, getBusinessDate, isIsoDate } from "@/lib/dates";

export type SaveAllocationInput = {
  businessDate: string;
  data: unknown;
  /** Version the editor started from; null when the day has no allocation yet. */
  version: string | null;
};

/** How far back / ahead an allocation may be edited. */
const PAST_DAYS = 1;
const FUTURE_DAYS = 14;

/**
 * Saves a day's allocation (the board autosaves after each change) and
 * rebuilds who may count which section — one round trip, one transaction.
 * A concurrent save by someone else is detected by the version and reported
 * instead of being overwritten.
 */
export async function saveAllocation(input: SaveAllocationInput): Promise<ActionResult<{ version: string }>> {
  return runAction(async () => {
    const session = await assertAllocator();
    const date = input?.businessDate;
    const today = getBusinessDate();
    if (!isIsoDate(date) || date < addDays(today, -PAST_DAYS) || date > addDays(today, FUTURE_DAYS)) {
      throw new UserError("Allocations can be edited from yesterday up to two weeks ahead.");
    }

    const [staff, allSections] = await Promise.all([
      db.select({ id: users.id }).from(users).where(and(eq(users.isActive, true), ne(users.role, "ADMIN"))),
      db.select({ id: sections.id }).from(sections),
    ]);
    const data = sanitizeAllocation(input.data, new Set(staff.map((s) => s.id)), new Set(allSections.map((s) => s.id)));
    const pairs = [...countersBySection(data)].flatMap(([sectionId, ids]) => [...ids].map((userId) => ({ sectionId, userId })));

    // Unique marker of THIS save: later statements only run if our write won.
    const savedAt = new Date();
    const won = sql`EXISTS (SELECT 1 FROM ${dutyAllocations} a WHERE a.business_date = ${date} AND a.updated_at = ${savedAt.toISOString()}::timestamptz)`;
    const json = JSON.stringify(data);

    const write =
      input.version === null
        ? db.execute(sql`
            INSERT INTO ${dutyAllocations} (business_date, data, updated_by, created_at, updated_at)
            VALUES (${date}, ${json}::jsonb, ${session.userId}, ${savedAt.toISOString()}::timestamptz, ${savedAt.toISOString()}::timestamptz)
            ON CONFLICT (business_date) DO NOTHING
            RETURNING business_date
          `)
        : db.execute(sql`
            UPDATE ${dutyAllocations}
            SET data = ${json}::jsonb, updated_by = ${session.userId}, updated_at = ${savedAt.toISOString()}::timestamptz
            WHERE business_date = ${date} AND date_trunc('milliseconds', updated_at) = ${input.version}::timestamptz
            RETURNING business_date
          `);

    const results = await atomic([
      write,
      db.execute(sql`DELETE FROM ${sectionAssignments} WHERE business_date = ${date} AND ${won}`),
      ...(pairs.length
        ? [
            db.execute(sql`
              INSERT INTO ${sectionAssignments} (business_date, section_id, user_id)
              SELECT ${date}::date, v.s, v.u
              FROM unnest(${`{${pairs.map((p) => p.sectionId).join(",")}}`}::uuid[], ${`{${pairs.map((p) => p.userId).join(",")}}`}::uuid[]) AS v(s, u)
              WHERE ${won}
            `),
          ]
        : []),
      // One audit entry per person per day every 10 minutes (autosave would otherwise flood the log).
      db.execute(sql`
        INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, new_value)
        SELECT ${session.userId}::uuid, 'ALLOCATION_UPDATED', 'allocation', ${date}, ${JSON.stringify({ businessDate: date })}::jsonb
        WHERE ${won} AND NOT EXISTS (
          SELECT 1 FROM ${auditLogs} l
          WHERE l.action = 'ALLOCATION_UPDATED' AND l.entity_id = ${date} AND l.user_id = ${session.userId}
            AND l.created_at > now() - interval '10 minutes')
      `),
    ]);

    const written = (results[0] as { rows?: unknown[] }).rows ?? [];
    if (written.length === 0) {
      throw new UserError("Someone else changed this allocation. Showing the latest version — please redo your last change.", {
        conflict: "1",
      });
    }
    return { ok: true, data: { version: savedAt.toISOString() } };
  });
}
