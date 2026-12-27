import "server-only";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { db } from "@kg/db";
import { sectionAssignments, sections, sectionStaff, staffDayTeams, staffShifts, users } from "@kg/db/schema";
import { datesBetween, effectiveSections, isPermanentSection, type PlanCell, rosterOnly, rosterSections } from "@/lib/roster";
import { WEEK_OFF, type WorkShift } from "@/lib/shifts";
import { getWorkShifts } from "./shifts";
import { isStaffAccount, staffRank } from "@/lib/data/staff-filter";

/**
 * Permanent Kitchen staff: user id → their permanent section id(s). Someone put
 * in the Kitchen on the roster stays there every day unless a day says otherwise
 * (active staff, active sections only).
 */
export async function getPermanentStaff(): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ userId: sectionStaff.userId, sectionId: sectionStaff.sectionId, slug: sections.slug })
    .from(sectionStaff)
    .innerJoin(users, eq(users.id, sectionStaff.userId))
    .innerJoin(sections, eq(sections.id, sectionStaff.sectionId))
    .where(and(eq(users.isActive, true), isStaffAccount(), eq(sections.isActive, true)));
  const map = new Map<string, string[]>();
  for (const r of rows) if (isPermanentSection(r.slug)) map.set(r.userId, [...(map.get(r.userId) ?? []), r.sectionId]);
  return map;
}

/**
 * Who is in each section on a day (section id → active staff ids), as counting access sees it:
 * the Duty Roster, less anyone on week off. Days before the roster took over keep the old
 * duty sheets and the Kitchen's every-day list.
 */
export async function getSectionPeople(businessDate: string): Promise<Map<string, string[]>> {
  const [off, placed, permanent] = await Promise.all([
    db
      .select({ userId: staffShifts.userId })
      .from(staffShifts)
      .where(and(eq(staffShifts.businessDate, businessDate), eq(staffShifts.shift, WEEK_OFF))),
    rosterOnly(businessDate)
      ? db
          .select({ sectionId: staffDayTeams.sectionId, userId: staffDayTeams.userId })
          .from(staffDayTeams)
          .innerJoin(users, eq(users.id, staffDayTeams.userId))
          .where(and(eq(staffDayTeams.businessDate, businessDate), eq(users.isActive, true), isStaffAccount()))
      : Promise.all([
          db
            .selectDistinct({ sectionId: sectionAssignments.sectionId, userId: sectionAssignments.userId })
            .from(sectionAssignments)
            .where(eq(sectionAssignments.businessDate, businessDate)),
          db
            .select({ sectionId: sectionStaff.sectionId, userId: sectionStaff.userId })
            .from(sectionStaff)
            .innerJoin(users, eq(users.id, sectionStaff.userId))
            .where(and(eq(users.isActive, true), isStaffAccount())),
        ]).then(([a, b]) => [...a, ...b]),
    rosterOnly(businessDate) ? getPermanentStaff() : Promise.resolve(new Map<string, string[]>()),
  ]);
  const away = new Set(off.map((o) => o.userId));
  // Permanent Kitchen staff with nothing set for the day are in the Kitchen.
  const hasDay = new Set(placed.map((p) => p.userId));
  const defaults = [...permanent].flatMap(([userId, ids]) => (hasDay.has(userId) ? [] : ids.map((sectionId) => ({ sectionId, userId }))));
  const map = new Map<string, string[]>();
  for (const { sectionId, userId } of [...placed, ...defaults]) {
    if (away.has(userId)) continue;
    const list = map.get(sectionId) ?? [];
    if (!list.includes(userId)) list.push(userId);
    map.set(sectionId, list);
  }
  return map;
}

export type RosterRange = {
  dates: string[];
  staff: { id: string; fullName: string; code: string; role: "TL" | "ASSOCIATE" }[];
  /** Roster sections in order (Lobby, Lounge, Gold, Kitchen). */
  sections: { id: string; slug: string; name: string }[];
  /** Shifts in use, plus archived ones that appear in the range. */
  shifts: WorkShift[];
  /** Per person, one cell per date (same order as `dates`). */
  cells: Record<string, PlanCell[]>;
  /** Permanent Kitchen staff. */
  permanent: Record<string, string[]>;
};

/** The roster for a range of dates as the plan table and its PDF show it (Kitchen defaults filled in). */
export async function getRosterRange(from: string, to: string): Promise<RosterRange> {
  const dates = datesBetween(from, to);
  const [staff, allSections, shifts, teamRows, shiftRows, permanent] = await Promise.all([
    db
      .select({ id: users.id, fullName: users.fullName, code: users.username, role: staffRank })
      .from(users)
      .where(and(eq(users.isActive, true), isStaffAccount()))
      .orderBy(asc(users.fullName)),
    db.select({ id: sections.id, slug: sections.slug, name: sections.name, isActive: sections.isActive }).from(sections),
    getWorkShifts(),
    db
      .select({ date: staffDayTeams.businessDate, userId: staffDayTeams.userId, sectionId: staffDayTeams.sectionId })
      .from(staffDayTeams)
      .where(and(gte(staffDayTeams.businessDate, from), lte(staffDayTeams.businessDate, to))),
    db
      .select({ date: staffShifts.businessDate, userId: staffShifts.userId, shift: staffShifts.shift })
      .from(staffShifts)
      .where(and(gte(staffShifts.businessDate, from), lte(staffShifts.businessDate, to))),
    getPermanentStaff(),
  ]);
  const offered = rosterSections(allSections);
  const valid = new Set(offered.map((s) => s.id));
  const teams = new Map<string, string[]>();
  for (const r of teamRows) if (valid.has(r.sectionId)) teams.set(`${r.userId}|${r.date}`, [...(teams.get(`${r.userId}|${r.date}`) ?? []), r.sectionId]);
  const shiftOf = new Map(shiftRows.map((r) => [`${r.userId}|${r.date}`, r.shift]));
  const cells: Record<string, PlanCell[]> = {};
  for (const p of staff) {
    cells[p.id] = dates.map((d) => {
      const shift = shiftOf.get(`${p.id}|${d}`) ?? null;
      const eff = effectiveSections(teams.get(`${p.id}|${d}`), shift === WEEK_OFF, permanent.get(p.id));
      return { section: eff.sections[0] ?? null, shift, byDefault: eff.byDefault };
    });
  }
  const used = new Set(shiftRows.map((r) => r.shift));
  return {
    dates,
    staff: staff as RosterRange["staff"],
    sections: offered.map(({ id, slug, name }) => ({ id, slug, name })),
    shifts: shifts.filter((s) => s.isActive || used.has(s.id)),
    cells,
    permanent: Object.fromEntries(permanent),
  };
}
