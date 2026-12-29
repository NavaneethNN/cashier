"use server";

import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db, type Tx, withTransaction } from "@kg/db";
import { auditLogs, roles, sections, sectionStaff, staffDayTeams, staffShifts, users, workShifts } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { audit } from "@kg/core/audit";
import { assertPermission } from "@/lib/auth/dal";
import { addDays, formatDate, getBusinessDate } from "@kg/core/dates";
import { datesBetween, isPermanentSection, MAX_RANGE_DAYS, ROSTER_FUTURE_DAYS, ROSTER_ONLY_FROM, ROSTER_PAST_DAYS, rosterSections } from "@/lib/roster";
import { WEEK_OFF } from "@/lib/shifts";
import { isoDateSchema, uuidSchema } from "@/lib/validation";
import { isStaffAccount } from "@/lib/data/staff-filter";

/*
 * The duty roster: the admin (duty officer) sets, per day, which section
 * (Lobby, Lounge, Gold, Kitchen) each person works in and their shift, or
 * marks them on week off (no section that day), one day at a time or for a
 * range of dates. Rules: nobody is in two sections at once (one section a day);
 * someone put in the Kitchen stays in the Kitchen every day unless a day says
 * otherwise. Who may count a section on a day comes from here (src/lib/roster.ts).
 */

function checkDate(date: string) {
  const today = getBusinessDate();
  if (date < addDays(today, -ROSTER_PAST_DAYS) || date > addDays(today, ROSTER_FUTURE_DAYS)) {
    throw new UserError("The roster can be set from yesterday up to two months ahead.");
  }
}

/** A range of dates the roster can change: in the window, at most a month long. */
function checkRange(from: string, to: string): string[] {
  if (to < from) throw new UserError("The end date is before the start date.");
  checkDate(from);
  checkDate(to);
  const dates = datesBetween(from, to);
  if (dates.length > MAX_RANGE_DAYS) throw new UserError(`Pick at most ${MAX_RANGE_DAYS} days at a time.`);
  return dates;
}

/** The Kitchen and the other roster sections in use: id → slug. */
async function rosterSectionSlugs(): Promise<Map<string, string>> {
  const rows = await db.select({ id: sections.id, slug: sections.slug, name: sections.name, isActive: sections.isActive }).from(sections);
  return new Map(rosterSections(rows).map((s) => [s.id, s.slug]));
}

/** Makes someone permanent Kitchen staff (when they are put in the Kitchen). Returns true when they were not yet. */
async function makePermanent(adminId: string, userId: string, sectionId: string): Promise<boolean> {
  const added = await db.insert(sectionStaff).values({ sectionId, userId, addedBy: adminId }).onConflictDoNothing().returning({ userId: sectionStaff.userId });
  if (added.length === 0) return false;
  const [person] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, userId));
  await audit({
    userId: adminId,
    action: "SECTION_STAFF_UPDATED",
    entityType: "section",
    entityId: sectionId,
    newValue: { section: "Kitchen", added: [person?.fullName ?? ""], removed: [] },
  });
  return true;
}

/** One entry for a change to a range of dates. */
const auditRange = (userId: string, from: string, to: string, what: string) =>
  audit({
    userId,
    action: "SHIFTS_UPDATED",
    entityType: "shift",
    entityId: from,
    newValue: { businessDate: from, sheet: `${what}, to ${formatDate(to)}` },
  });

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

/** Only people whose role is on the Duty Roster can be put on it. */
async function checkOnRoster(userId: string): Promise<void> {
  const [person] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), isStaffAccount()));
  if (!person) throw new UserError("Staff member not found, or their role is not on the Duty Roster.");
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
    const session = await assertPermission("roster");
    const parsed = setShiftSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid shift.");
    const { businessDate, userId, shift } = parsed.data;
    checkDate(businessDate);
    await checkOnRoster(userId);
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
      ...(shift === WEEK_OFF ? [db.delete(staffDayTeams).where(and(eq(staffDayTeams.businessDate, businessDate), eq(staffDayTeams.userId, userId)))] : []),
      auditRoster(session.userId, businessDate),
    ]);
    return { ok: true };
  });
}

const setTeamsSchema = z.object({ businessDate: isoDateSchema, userId: uuidSchema, teams: z.array(uuidSchema).max(4) });

/**
 * Sets one person's section for a day (which ends a week off), or clears it.
 * Nobody is in two sections at once. Putting someone in the Kitchen makes them
 * permanent Kitchen staff: the Kitchen is their section every day by default.
 */
export async function setTeams(input: z.input<typeof setTeamsSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("roster");
    const parsed = setTeamsSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid section.");
    const { businessDate, userId } = parsed.data;
    const teams = [...new Set(parsed.data.teams)];
    checkDate(businessDate);
    await checkOnRoster(userId);
    if (teams.length > 1) throw new UserError("Nobody can be in two sections at the same time. Pick one section.");
    const valid = await rosterSectionSlugs();
    if (teams.some((id) => !valid.has(id))) throw new UserError("This section is not in use. Reload the page.");
    if (teams.length === 1 && isPermanentSection(valid.get(teams[0])!)) await makePermanent(session.userId, userId, teams[0]);
    await atomic([
      db.delete(staffDayTeams).where(and(eq(staffDayTeams.businessDate, businessDate), eq(staffDayTeams.userId, userId))),
      ...(teams.length
        ? [
            db.insert(staffDayTeams).values(teams.map((sectionId) => ({ businessDate, userId, sectionId }))),
            db.delete(staffShifts).where(and(eq(staffShifts.businessDate, businessDate), eq(staffShifts.userId, userId), eq(staffShifts.shift, WEEK_OFF))),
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
    const session = await assertPermission("roster");
    const parsed = copySchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid date.");
    const { businessDate } = parsed.data;
    checkDate(businessDate);
    const copied = await copyLastWorkingDay(session.userId, businessDate);
    await auditRoster(session.userId, businessDate);
    if (copied === 0) {
      throw new UserError(`Nothing to copy: everyone already has an entry, or no one worked in the last ${COPY_DAYS} days.`);
    }
    refresh();
    return { ok: true, data: { copied } };
  });
}

/** Copy previous day for one date; returns how many people were filled. */
async function copyLastWorkingDay(adminId: string, businessDate: string): Promise<number> {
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
        WHERE u.is_active AND EXISTS (SELECT 1 FROM ${roles} r WHERE r.id = u.role_id AND r.on_roster)
          AND NOT EXISTS (SELECT 1 FROM ${staffShifts} x WHERE x.business_date = ${businessDate} AND x.user_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM ${staffDayTeams} x WHERE x.business_date = ${businessDate} AND x.user_id = u.id)
      ),
      teams AS (
        -- One section each (nobody is in two at once).
        INSERT INTO ${staffDayTeams} (business_date, user_id, section_id)
        SELECT DISTINCT ON (x.user_id) ${businessDate}::date, x.user_id, x.section_id FROM (
          SELECT t.user_id, t.section_id
          FROM ${staffDayTeams} t JOIN src ON src.user_id = t.user_id AND t.business_date = src.day
          WHERE EXISTS (SELECT 1 FROM ${sections} s WHERE s.id = t.section_id AND s.is_active)
          UNION
          -- Before the roster took over, the Kitchen's people came from its every-day list (no roster
          -- section): copying such a day puts them in the Kitchen on the roster.
          SELECT k.user_id, k.section_id
          FROM ${sectionStaff} k JOIN src ON src.user_id = k.user_id
          WHERE src.day < ${ROSTER_ONLY_FROM}::date
            AND NOT EXISTS (SELECT 1 FROM ${staffDayTeams} t WHERE t.user_id = k.user_id AND t.business_date = src.day)
            AND EXISTS (SELECT 1 FROM ${sections} s WHERE s.id = k.section_id AND s.is_active)
        ) x
        ORDER BY x.user_id, x.section_id
        ON CONFLICT DO NOTHING
        RETURNING user_id
      ),
      shifts AS (
        INSERT INTO ${staffShifts} (business_date, user_id, shift, updated_by)
        SELECT ${businessDate}::date, s.user_id, s.shift, ${adminId}::uuid
        FROM ${staffShifts} s JOIN src ON src.user_id = s.user_id AND s.business_date = src.day
        -- An archived shift is not copied: the person shows as "Not set".
        WHERE EXISTS (SELECT 1 FROM ${workShifts} w WHERE w.id = s.shift AND w.is_active)
        ON CONFLICT DO NOTHING
        RETURNING user_id
      )
      SELECT user_id FROM teams UNION SELECT user_id FROM shifts
    `);
  return new Set(result.rows.map((r) => String(r.user_id))).size;
}

/* ------------------------------------------------------------------ */
/* Several days at once                                                */
/* ------------------------------------------------------------------ */

const setDaysSchema = z.object({
  userId: uuidSchema,
  dates: z.array(isoDateSchema).min(1).max(MAX_RANGE_DAYS),
  /** Section id, or null for none. */
  section: uuidSchema.nullable(),
  /** Shift id, WEEK_OFF, or null for not set. */
  shift: z.string().min(1).max(40).nullable(),
});

/**
 * Sets one person's section and shift on one or more days (e.g. every day of the
 * range shown), replacing what those days had. Week off means no section.
 */
export async function setRosterDays(input: z.input<typeof setDaysSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("roster");
    const parsed = setDaysSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid roster entry.");
    const { userId, section, shift } = parsed.data;
    const dates = [...new Set(parsed.data.dates)].sort();
    dates.forEach(checkDate);
    await checkOnRoster(userId);
    if (shift === WEEK_OFF && section) throw new UserError("Someone on week off has no section that day.");
    const valid = await rosterSectionSlugs();
    if (section && !valid.has(section)) throw new UserError("This section is not in use. Reload the page.");
    if (shift && shift !== WEEK_OFF) {
      const [row] = await db.select({ name: workShifts.name, isActive: workShifts.isActive }).from(workShifts).where(eq(workShifts.id, shift));
      if (!row) throw new UserError("This shift no longer exists. Reload the page.");
      if (!row.isActive) throw new UserError(`The ${row.name} shift is archived. Bring it back in Admin → Shifts to use it.`);
    }
    if (section && isPermanentSection(valid.get(section)!)) await makePermanent(session.userId, userId, section);
    await atomic([
      db.delete(staffDayTeams).where(and(eq(staffDayTeams.userId, userId), inArray(staffDayTeams.businessDate, dates))),
      db.delete(staffShifts).where(and(eq(staffShifts.userId, userId), inArray(staffShifts.businessDate, dates))),
      ...(section ? [db.insert(staffDayTeams).values(dates.map((businessDate) => ({ businessDate, userId, sectionId: section })))] : []),
      ...(shift ? [db.insert(staffShifts).values(dates.map((businessDate) => ({ businessDate, userId, shift, updatedBy: session.userId })))] : []),
    ]);
    if (dates.length === 1) await auditRoster(session.userId, dates[0]);
    else await auditRange(session.userId, dates[0], dates.at(-1)!, "One person, several days");
    refresh();
    return { ok: true };
  });
}

const permanentSchema = z.object({ userId: uuidSchema });

/** Takes someone off the permanent Kitchen staff: from now on they need a section each day. Days already set stay. */
export async function removePermanent(input: z.input<typeof permanentSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("roster");
    const parsed = permanentSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid request.");
    const { userId } = parsed.data;
    const slugs = await rosterSectionSlugs();
    const permanentIds = [...slugs].filter(([, slug]) => isPermanentSection(slug)).map(([id]) => id);
    if (permanentIds.length === 0) return { ok: true };
    const removed = await db
      .delete(sectionStaff)
      .where(and(eq(sectionStaff.userId, userId), inArray(sectionStaff.sectionId, permanentIds)))
      .returning({ sectionId: sectionStaff.sectionId });
    if (removed.length) {
      const [person] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, userId));
      await audit({
        userId: session.userId,
        action: "SECTION_STAFF_UPDATED",
        entityType: "section",
        entityId: removed[0].sectionId,
        newValue: { section: "Kitchen", added: [], removed: [person?.fullName ?? ""] },
      });
    }
    refresh();
    return { ok: true, message: "Removed from permanent Kitchen staff" };
  });
}

/**
 * Copies one day's roster onto another (section, shift and week off, as set on
 * the source day). `overwrite`: the target becomes exactly the source;
 * otherwise only people with nothing set on the target are filled.
 */
async function copyDay(tx: Tx, adminId: string, source: string, target: string, overwrite: boolean): Promise<number> {
  const people = await tx.execute(sql`
    SELECT u.id FROM ${users} u
    WHERE u.is_active AND EXISTS (SELECT 1 FROM ${roles} r WHERE r.id = u.role_id AND r.on_roster)
      AND (${overwrite} OR (
        NOT EXISTS (SELECT 1 FROM ${staffShifts} x WHERE x.business_date = ${target} AND x.user_id = u.id)
        AND NOT EXISTS (SELECT 1 FROM ${staffDayTeams} x WHERE x.business_date = ${target} AND x.user_id = u.id)))
  `);
  const ids = people.rows.map((r) => String(r.id));
  if (ids.length === 0) return 0;
  if (overwrite) {
    await tx.delete(staffDayTeams).where(and(eq(staffDayTeams.businessDate, target), inArray(staffDayTeams.userId, ids)));
    await tx.delete(staffShifts).where(and(eq(staffShifts.businessDate, target), inArray(staffShifts.userId, ids)));
  }
  const idList = sql`ARRAY[${sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  )}]`;
  const teams = await tx.execute(sql`
    INSERT INTO ${staffDayTeams} (business_date, user_id, section_id)
    SELECT DISTINCT ON (t.user_id) ${target}::date, t.user_id, t.section_id
    FROM ${staffDayTeams} t
    WHERE t.business_date = ${source} AND t.user_id = ANY(${idList})
      AND EXISTS (SELECT 1 FROM ${sections} s WHERE s.id = t.section_id AND s.is_active)
    ORDER BY t.user_id, t.section_id
    ON CONFLICT DO NOTHING
    RETURNING user_id
  `);
  const shifts = await tx.execute(sql`
    INSERT INTO ${staffShifts} (business_date, user_id, shift, updated_by)
    SELECT ${target}::date, s.user_id, s.shift, ${adminId}::uuid
    FROM ${staffShifts} s
    WHERE s.business_date = ${source} AND s.user_id = ANY(${idList})
      AND (s.shift = ${WEEK_OFF} OR EXISTS (SELECT 1 FROM ${workShifts} w WHERE w.id = s.shift AND w.is_active))
    ON CONFLICT DO NOTHING
    RETURNING user_id
  `);
  return new Set([...teams.rows, ...shifts.rows].map((r) => String(r.user_id))).size;
}

const rangeSchema = z.object({ from: isoDateSchema, to: isoDateSchema });
const rangeToolSchema = rangeSchema.extend({
  tool: z.enum(["previous-day", "repeat-week", "copy-day", "clear"]),
  /** copy-day: the day to copy. */
  source: isoDateSchema.optional(),
  /** repeat-week and copy-day: replace what is already set (otherwise fill only people with nothing set). */
  overwrite: z.boolean().default(false),
});

const TOOL_LABEL = {
  "previous-day": "Copy previous day",
  "repeat-week": "Repeat the week before",
  "copy-day": "Copy a day",
  clear: "Clear",
} as const;

/**
 * Range tools for the dates shown:
 *  - previous-day: each day in turn, everyone with nothing set gets their last working day;
 *  - repeat-week: each day gets the same weekday of the week before (week offs included);
 *  - copy-day: each day gets `source`'s roster;
 *  - clear: removes every entry in the range (permanent Kitchen staff stay in the Kitchen).
 */
export async function rosterRangeTool(input: z.input<typeof rangeToolSchema>): Promise<ActionResult<{ changed: number }>> {
  return runAction(async () => {
    const session = await assertPermission("roster");
    const parsed = rangeToolSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid request.");
    const { from, to, tool, source, overwrite } = parsed.data;
    const dates = checkRange(from, to);
    let changed = 0;
    if (tool === "previous-day") {
      for (const d of dates) changed += await copyLastWorkingDay(session.userId, d);
    } else if (tool === "clear") {
      const [a, b] = (await atomic([
        db
          .delete(staffDayTeams)
          .where(and(gte(staffDayTeams.businessDate, from), lte(staffDayTeams.businessDate, to)))
          .returning({ id: staffDayTeams.userId }),
        db
          .delete(staffShifts)
          .where(and(gte(staffShifts.businessDate, from), lte(staffShifts.businessDate, to)))
          .returning({ id: staffShifts.userId }),
      ])) as { id: string }[][];
      changed = a.length + b.length;
    } else {
      if (tool === "copy-day" && !source) throw new UserError("Pick the day to copy.");
      changed = await withTransaction(async (tx) => {
        let n = 0;
        // In date order, so a range longer than a week repeats what it has just filled.
        for (const d of dates) {
          const from_ = tool === "repeat-week" ? addDays(d, -7) : source!;
          if (from_ === d) continue;
          n += await copyDay(tx, session.userId, from_, d, overwrite);
        }
        return n;
      });
    }
    await auditRange(session.userId, from, to, tool === "copy-day" ? `${TOOL_LABEL[tool]} (${formatDate(source!)})` : TOOL_LABEL[tool]);
    refresh();
    return { ok: true, data: { changed } };
  });
}
