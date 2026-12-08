"use server";

import { and, desc, eq, lt, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@/db";
import { auditLogs, sections, staffDayTeams, staffShifts, users } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { teamSections } from "@/lib/allocation";
import { assertAdmin } from "@/lib/auth/dal";
import { addDays, getBusinessDate } from "@/lib/dates";
import { SHIFT_IDS, type Shift } from "@/lib/shifts";
import { isoDateSchema, uuidSchema } from "@/lib/validation";

/*
 * The daily roster: the admin (duty officer) sets, per day, which team
 * (Lobby / Gold) each person works in and their shift. Each tap saves.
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

const setShiftSchema = z.object({ businessDate: isoDateSchema, userId: uuidSchema, shift: z.enum(SHIFT_IDS as [Shift, ...Shift[]]).nullable() });

/** Sets or clears one person's shift for a day. */
export async function setShift(input: z.input<typeof setShiftSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const parsed = setShiftSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid shift.");
    const { businessDate, userId, shift } = parsed.data;
    checkDate(businessDate);
    await staffRole(userId);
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
      auditRoster(session.userId, businessDate),
    ]);
    return { ok: true };
  });
}

const setTeamsSchema = z.object({ businessDate: isoDateSchema, userId: uuidSchema, teams: z.array(uuidSchema).max(4) });

/** Sets one person's team(s) for a day. Associates work in one team; a TL may lead both (a common TL). */
export async function setTeams(input: z.input<typeof setTeamsSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const parsed = setTeamsSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid team.");
    const { businessDate, userId } = parsed.data;
    const teams = [...new Set(parsed.data.teams)];
    checkDate(businessDate);
    const role = await staffRole(userId);
    if (role === "ASSOCIATE" && teams.length > 1) throw new UserError("An associate works in one team.");
    const valid = new Set(teamSections(await db.select({ id: sections.id, slug: sections.slug, name: sections.name }).from(sections)).map((t) => t.section.id));
    if (teams.some((id) => !valid.has(id))) throw new UserError("Unknown team.");
    await atomic([
      db.delete(staffDayTeams).where(and(eq(staffDayTeams.businessDate, businessDate), eq(staffDayTeams.userId, userId))),
      ...(teams.length ? [db.insert(staffDayTeams).values(teams.map((sectionId) => ({ businessDate, userId, sectionId })))] : []),
      auditRoster(session.userId, businessDate),
    ]);
    return { ok: true };
  });
}

const copySchema = z.object({ businessDate: isoDateSchema });

/**
 * Fills the day from the latest earlier day with a roster: teams and shifts of
 * active staff who have none set yet on this day (anything already set stays).
 */
export async function copyRoster(input: z.input<typeof copySchema>): Promise<ActionResult<{ copied: number; from: string }>> {
  return runAction(async () => {
    const session = await assertAdmin();
    const parsed = copySchema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid date.");
    const { businessDate } = parsed.data;
    checkDate(businessDate);
    const [[lastShift], [lastTeam]] = await Promise.all([
      db.select({ d: staffShifts.businessDate }).from(staffShifts).where(lt(staffShifts.businessDate, businessDate)).orderBy(desc(staffShifts.businessDate)).limit(1),
      db.select({ d: staffDayTeams.businessDate }).from(staffDayTeams).where(lt(staffDayTeams.businessDate, businessDate)).orderBy(desc(staffDayTeams.businessDate)).limit(1),
    ]);
    const from = [lastShift?.d, lastTeam?.d].filter((d): d is string => Boolean(d)).sort().at(-1);
    if (!from) throw new UserError("No earlier day has a roster to copy.");
    const [shifts, teams] = await atomic([
      db.execute(sql`
        INSERT INTO ${staffShifts} (business_date, user_id, shift, updated_by)
        SELECT ${businessDate}::date, s.user_id, s.shift, ${session.userId}::uuid
        FROM ${staffShifts} s JOIN ${users} u ON u.id = s.user_id AND u.is_active
        WHERE s.business_date = ${from}
        ON CONFLICT (business_date, user_id) DO NOTHING
        RETURNING user_id
      `),
      db.execute(sql`
        INSERT INTO ${staffDayTeams} (business_date, user_id, section_id)
        SELECT ${businessDate}::date, t.user_id, t.section_id
        FROM ${staffDayTeams} t JOIN ${users} u ON u.id = t.user_id AND u.is_active
        WHERE t.business_date = ${from}
          AND NOT EXISTS (SELECT 1 FROM ${staffDayTeams} x WHERE x.business_date = ${businessDate} AND x.user_id = t.user_id)
        ON CONFLICT DO NOTHING
        RETURNING user_id
      `),
      auditRoster(session.userId, businessDate),
    ]);
    const people = new Set([...((shifts as { rows?: { user_id: string }[] }).rows ?? []), ...((teams as { rows?: { user_id: string }[] }).rows ?? [])].map((r) => r.user_id));
    refresh();
    return { ok: true, data: { copied: people.size, from } };
  });
}
