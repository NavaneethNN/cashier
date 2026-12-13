"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@/db";
import { auditLogs, sections, sectionStaff, staffDayTeams, staffShifts, users, workShifts } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { assertAdmin } from "@/lib/auth/dal";
import { addDays, getBusinessDate } from "@/lib/dates";
import { ROSTER_ONLY_FROM, rosterSections } from "@/lib/roster";
import { WEEK_OFF } from "@/lib/shifts";
import { isoDateSchema, uuidSchema } from "@/lib/validation";

/*
 * The daily roster: the admin (duty officer) sets, per day, which section
 * (Lobby, Lounge, Gold, Kitchen) each person works in and their shift, or
 * marks them on week off (no section that day). Each tap saves. Who may count
 * a section on a day comes from here (src/lib/roster.ts).
 */

/** Same window as the duty sheets. */
const PAST_DAYS = 1;
const FUTURE_DAYS = 14;

function checkDate(date: string) {
  const today = getBusinessDate();
  if (date < addDays(today, -PAST_DAYS) || date > addDays(today, FUTURE_DAYS)) {
    throw new UserError("The roster can be set from yesterday up to two weeks ahead.");
  }
}

/** One audit entry per admin per day every 10 minutes (each tap saves). */
const auditRoster = (userId: string, date: string) =>
  db.execute(sql`
    INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, new_value)
    SELECT ${userId}::uuid, 'SHIFTS_UPDATED', 'shift', ${date}, ${JSON.stringify({ businessDate: date })}::jsonb
    WHERE NOT EXISTS (
      SELECT 1 FROM ${auditLogs} l
      WHERE l.action = 'SHIFTS_UPDATED' AND l.entity_id = ${date} AND l.user_id = ${userId}
        AND l.created_at > now() - interval '10 minutes')
  `);

async function staffRole(userId: string): Promise<"TL" | "ASSOCIATE"> {
  const [person] = await db
    .select({ role: users.role })
    .from(users)
    .where(and(eq(users.id, userId), ne(users.role, "ADMIN")));
  if (!person) throw new UserError("Staff member not found.");
  return person.role as "TL" | "ASSOCIATE";
}

const setShiftSchema = z.object({ businessDate: isoDateSchema, userId: uuidSchema, shift: z.string().min(1).max(40).nullable() });

/** A shift can be put on the roster while it is in use (Admin → Shifts); an archived one only stays where it already is. */
async function checkShift(shift: string, businessDate: string, userId: string) {
  if (shift === WEEK_OFF) return;
  const [row] = await db.select({ name: workShifts.name, isActive: workShifts.isActive }).from(workShifts).where(eq(workShifts.id, shift));
  if (!row) throw new UserError("This shift no longer exists. Reload the page.");
  if (row.isActive) return;
  const [current] = await db
    .select({ shift: staffShifts.shift })
    .from(staffShifts)
    .where(and(eq(staffShifts.businessDate, businessDate), eq(staffShifts.userId, userId)));
  if (current?.shift !== shift) throw new UserError(`The ${row.name} shift is archived. Bring it back in Admin → Shifts to use it.`);
}

/** Sets or clears one person's shift for a day, or marks them on week off (which also clears their team). */
export async function setShift(input: z.input<typeof setShiftSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const parsed = setShiftSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid shift.");
    const { businessDate, userId, shift } = parsed.data;
    checkDate(businessDate);
    await staffRole(userId);
    if (shift !== null) await checkShift(shift, businessDate, userId);
    await atomic([
      shift === null
        ? db.delete(staffShifts).where(and(eq(staffShifts.businessDate, businessDate), eq(staffShifts.userId, userId)))
        : db
            .insert(staffShifts)
            .values({ businessDate, userId, shift, updatedBy: session.userId })
            .onConflictDoUpdate({
              target: [staffShifts.businessDate, staffShifts.userId],
              set: { shift, updatedBy: session.userId, updatedAt: new Date() },
            }),
      ...(shift === WEEK_OFF
        ? [db.delete(staffDayTeams).where(and(eq(staffDayTeams.businessDate, businessDate), eq(staffDayTeams.userId, userId)))]
        : []),
      auditRoster(session.userId, businessDate),
    ]);
    return { ok: true };
  });
}

const setTeamsSchema = z.object({ businessDate: isoDateSchema, userId: uuidSchema, teams: z.array(uuidSchema).max(4) });

/**
 * Sets one person's section(s) for a day (which ends a week off). Associates work in one
 * section; a TL may lead more than one (e.g. Lobby and Gold as a common TL).
 */
export async function setTeams(input: z.input<typeof setTeamsSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const parsed = setTeamsSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid section.");
    const { businessDate, userId } = parsed.data;
    const teams = [...new Set(parsed.data.teams)];
    checkDate(businessDate);
    const role = await staffRole(userId);
    if (role === "ASSOCIATE" && teams.length > 1) throw new UserError("An associate works in one section a day.");
    const valid = new Set(
      rosterSections(await db.select({ id: sections.id, slug: sections.slug, name: sections.name, isActive: sections.isActive }).from(sections)).map(
        (s) => s.id,
      ),
    );
    if (teams.some((id) => !valid.has(id))) throw new UserError("This section is not in use. Reload the page.");
    await atomic([
      db.delete(staffDayTeams).where(and(eq(staffDayTeams.businessDate, businessDate), eq(staffDayTeams.userId, userId))),
      ...(teams.length
        ? [
            db.insert(staffDayTeams).values(teams.map((sectionId) => ({ businessDate, userId, sectionId }))),
            db
              .delete(staffShifts)
              .where(and(eq(staffShifts.businessDate, businessDate), eq(staffShifts.userId, userId), eq(staffShifts.shift, WEEK_OFF))),
          ]
        : []),
      auditRoster(session.userId, businessDate),
    ]);
    return { ok: true };
  });
}

const copySchema = z.object({ businessDate: isoDateSchema });
/** How far back "Copy previous day" looks for someone's last working day. */
const COPY_DAYS = 14;

/**
 * Fills the day for active staff with nothing set yet: each person gets the
 * shift and section(s) of their own last working day in the past two weeks.
 * Week offs are never copied (they move), so someone who was off yesterday
 * gets the day before. Anything already set on this day stays.
 */
export async function copyRoster(input: z.input<typeof copySchema>): Promise<ActionResult<{ copied: number }>> {
  return runAction(async () => {
    const session = await assertAdmin();
    const parsed = copySchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid date.");
    const { businessDate } = parsed.data;
    checkDate(businessDate);
    const since = addDays(businessDate, -COPY_DAYS);
    // One statement (one snapshot): for each active person with nothing on this day, find their
    // last working day (a team or a shift, not a week off) and copy that day's team(s) and shift.
    const result = await db.execute(sql`
      WITH src AS (
        SELECT u.id AS user_id, (
          SELECT max(d.day) FROM (
            SELECT business_date AS day FROM ${staffDayTeams} WHERE user_id = u.id
            UNION SELECT business_date FROM ${staffShifts} WHERE user_id = u.id AND shift <> 'WEEK_OFF'
          ) d
          WHERE d.day < ${businessDate} AND d.day >= ${since}
            AND NOT EXISTS (SELECT 1 FROM ${staffShifts} o WHERE o.user_id = u.id AND o.business_date = d.day AND o.shift = 'WEEK_OFF')
        ) AS day
        FROM ${users} u
        WHERE u.is_active AND u.role <> 'ADMIN'
          AND NOT EXISTS (SELECT 1 FROM ${staffShifts} x WHERE x.business_date = ${businessDate} AND x.user_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM ${staffDayTeams} x WHERE x.business_date = ${businessDate} AND x.user_id = u.id)
      ),
      teams AS (
        INSERT INTO ${staffDayTeams} (business_date, user_id, section_id)
        SELECT ${businessDate}::date, t.user_id, t.section_id
        FROM ${staffDayTeams} t JOIN src ON src.user_id = t.user_id AND t.business_date = src.day
        WHERE EXISTS (SELECT 1 FROM ${sections} s WHERE s.id = t.section_id AND s.is_active)
        UNION
        -- Before the roster took over, the Kitchen's people came from its every-day list (no roster
        -- section): copying such a day puts them in the Kitchen on the roster.
        SELECT ${businessDate}::date, k.user_id, k.section_id
        FROM ${sectionStaff} k JOIN src ON src.user_id = k.user_id
        WHERE src.day < ${ROSTER_ONLY_FROM}::date
          AND NOT EXISTS (SELECT 1 FROM ${staffDayTeams} t WHERE t.user_id = k.user_id AND t.business_date = src.day)
          AND EXISTS (SELECT 1 FROM ${sections} s WHERE s.id = k.section_id AND s.is_active)
        ON CONFLICT DO NOTHING
        RETURNING user_id
      ),
      shifts AS (
        INSERT INTO ${staffShifts} (business_date, user_id, shift, updated_by)
        SELECT ${businessDate}::date, s.user_id, s.shift, ${session.userId}::uuid
        FROM ${staffShifts} s JOIN src ON src.user_id = s.user_id AND s.business_date = src.day
        -- An archived shift is not copied: the person shows as "Not set".
        WHERE EXISTS (SELECT 1 FROM ${workShifts} w WHERE w.id = s.shift AND w.is_active)
        ON CONFLICT DO NOTHING
        RETURNING user_id
      )
      SELECT user_id FROM teams UNION SELECT user_id FROM shifts
    `);
    await auditRoster(session.userId, businessDate);
    const people = new Set(result.rows.map((r) => String(r.user_id)));
    if (people.size === 0) {
      throw new UserError(`Nothing to copy: everyone already has an entry, or no one worked in the last ${COPY_DAYS} days.`);
    }
    refresh();
    return { ok: true, data: { copied: people.size } };
  });
}
