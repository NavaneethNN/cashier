"use server";

import { and, eq, sql } from "drizzle-orm";
import { atomic, db } from "@kg/db";
import { getShiftMap } from "@/lib/data/shifts";
import { auditLogs, dutyAllocations, sectionAssignments, sections, sectionStaff, staffShifts, users } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { type AllocationData, countersBySection, rowScopeFor, rowScopeViolation, sanitizeAllocation, sheetKindOf, sheetSectionIds } from "@/lib/allocation";
import { assertSheetEditor } from "@/lib/auth/dal";
import { addDays, getBusinessDate, isIsoDate } from "@kg/core/dates";
import { isStaffAccount } from "@/lib/data/staff-filter";

export type SaveAllocationInput = {
  businessDate: string;
  /** The team's section (Lobby or Gold): which sheet this is. */
  sheetId: string;
  data: unknown;
  /** Version the editor started from; null when the day has no allocation yet. */
  version: string | null;
};

/** How far back / ahead an allocation may be edited. */
const PAST_DAYS = 1;
const FUTURE_DAYS = 14;

/**
 * Saves a team's sheet for a day (the board autosaves after each change) and
 * rebuilds who may count which section from it — one round trip, one
 * transaction. Only the admin and the team's TLs may save it.
 * A concurrent save by someone else is detected by the version and reported
 * instead of being overwritten.
 */
export async function saveAllocation(input: SaveAllocationInput): Promise<ActionResult<{ version: string }>> {
  return runAction(async () => {
    const date = input?.businessDate;
    const today = getBusinessDate();
    if (!isIsoDate(date) || date < addDays(today, -PAST_DAYS) || date > addDays(today, FUTURE_DAYS)) {
      throw new UserError("Allocations can be edited from yesterday up to two weeks ahead.");
    }
    const session = await assertSheetEditor(input?.sheetId, date);
    const sheetId = input.sheetId;

    const [staff, allSections, [stored], [mine], fixedStaff] = await Promise.all([
      db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.isActive, true), isStaffAccount())),
      db.select({ id: sections.id, slug: sections.slug, name: sections.name }).from(sections),
      db
        .select({ data: dutyAllocations.data })
        .from(dutyAllocations)
        .where(and(eq(dutyAllocations.businessDate, date), eq(dutyAllocations.sectionId, input.sheetId)))
        .limit(1),
      db
        .select({ shift: staffShifts.shift })
        .from(staffShifts)
        .where(and(eq(staffShifts.businessDate, date), eq(staffShifts.userId, session.userId)))
        .limit(1),
      // The admin's every-day Kitchen staff are not on the day sheets from today on (earlier days keep who was there).
      date >= today ? db.selectDistinct({ id: sectionStaff.userId }).from(sectionStaff) : Promise.resolve([]),
    ]);
    const fixedIds = new Set(fixedStaff.map((f) => f.id));
    const kind = sheetKindOf(sheetId, allSections);
    if (!kind) throw new UserError("Unknown team sheet.");
    const sheetName = allSections.find((s) => s.id === sheetId)!.name;
    // A sheet holds only its own sections (e.g. Lobby + Lounge + Kitchen) and always its own table.
    const data = sanitizeAllocation(
      input.data,
      new Set(staff.map((s) => s.id).filter((id) => !fixedIds.has(id))),
      new Set(sheetSectionIds(sheetId, kind, allSections)),
    );
    data.grid.sectionId = sheetId;
    // By what the TL's shift works as: a Morning-type TL fills the slots up to the Special Show Interval, an Evening shift TL from the Special Show Finishing.
    const scope = rowScopeFor(session.access, mine ? (await getShiftMap()).get(mine.shift)?.worksAs : undefined);
    const broken = rowScopeViolation((stored?.data as AllocationData | undefined) ?? null, data, scope);
    if (broken) throw new UserError(broken);
    const pairs = [...countersBySection(data)].flatMap(([sectionId, ids]) => [...ids].map((userId) => ({ sectionId, userId })));

    // Unique marker of THIS save: later statements only run if our write won.
    const savedAt = new Date();
    const won = sql`EXISTS (SELECT 1 FROM ${dutyAllocations} a WHERE a.business_date = ${date} AND a.section_id = ${sheetId} AND a.updated_at = ${savedAt.toISOString()}::timestamptz)`;
    const entityId = `${date}/${sheetName}`;
    const json = JSON.stringify(data);

    const write =
      input.version === null
        ? db.execute(sql`
            INSERT INTO ${dutyAllocations} (business_date, section_id, data, updated_by, created_at, updated_at)
            VALUES (${date}, ${sheetId}, ${json}::jsonb, ${session.userId}, ${savedAt.toISOString()}::timestamptz, ${savedAt.toISOString()}::timestamptz)
            ON CONFLICT (business_date, section_id) DO NOTHING
            RETURNING business_date
          `)
        : db.execute(sql`
            UPDATE ${dutyAllocations}
            SET data = ${json}::jsonb, updated_by = ${session.userId}, updated_at = ${savedAt.toISOString()}::timestamptz
            WHERE business_date = ${date} AND section_id = ${sheetId} AND date_trunc('milliseconds', updated_at) = ${input.version}::timestamptz
            RETURNING business_date
          `);

    const results = await atomic([
      write,
      db.execute(sql`DELETE FROM ${sectionAssignments} WHERE business_date = ${date} AND sheet_id = ${sheetId} AND ${won}`),
      ...(pairs.length
        ? [
            db.execute(sql`
              INSERT INTO ${sectionAssignments} (business_date, sheet_id, section_id, user_id)
              SELECT ${date}::date, ${sheetId}::uuid, v.s, v.u
              FROM unnest(${`{${pairs.map((p) => p.sectionId).join(",")}}`}::uuid[], ${`{${pairs.map((p) => p.userId).join(",")}}`}::uuid[]) AS v(s, u)
              WHERE ${won}
            `),
          ]
        : []),
      // One audit entry per person per day every 10 minutes (autosave would otherwise flood the log).
      db.execute(sql`
        INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, new_value)
        SELECT ${session.userId}::uuid, 'ALLOCATION_UPDATED', 'allocation', ${entityId}, ${JSON.stringify({ businessDate: date, sheet: sheetName })}::jsonb
        WHERE ${won} AND NOT EXISTS (
          SELECT 1 FROM ${auditLogs} l
          WHERE l.action = 'ALLOCATION_UPDATED' AND l.entity_id = ${entityId} AND l.user_id = ${session.userId}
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
