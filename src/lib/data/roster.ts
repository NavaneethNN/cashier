import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { sectionAssignments, sectionStaff, staffDayTeams, staffShifts, users } from "@/db/schema";
import { rosterOnly } from "@/lib/roster";
import { WEEK_OFF } from "@/lib/shifts";

/**
 * Who is in each section on a day (section id → active staff ids), as counting access sees it:
 * the Daily Roster, less anyone on week off. Days before the roster took over keep the old
 * duty sheets and the Kitchen's every-day list.
 */
export async function getSectionPeople(businessDate: string): Promise<Map<string, string[]>> {
  const [off, placed] = await Promise.all([
    db
      .select({ userId: staffShifts.userId })
      .from(staffShifts)
      .where(and(eq(staffShifts.businessDate, businessDate), eq(staffShifts.shift, WEEK_OFF))),
    rosterOnly(businessDate)
      ? db
          .select({ sectionId: staffDayTeams.sectionId, userId: staffDayTeams.userId })
          .from(staffDayTeams)
          .innerJoin(users, eq(users.id, staffDayTeams.userId))
          .where(and(eq(staffDayTeams.businessDate, businessDate), eq(users.isActive, true), ne(users.role, "ADMIN")))
      : Promise.all([
          db
            .selectDistinct({ sectionId: sectionAssignments.sectionId, userId: sectionAssignments.userId })
            .from(sectionAssignments)
            .where(eq(sectionAssignments.businessDate, businessDate)),
          db
            .select({ sectionId: sectionStaff.sectionId, userId: sectionStaff.userId })
            .from(sectionStaff)
            .innerJoin(users, eq(users.id, sectionStaff.userId))
            .where(and(eq(users.isActive, true), ne(users.role, "ADMIN"))),
        ]).then(([a, b]) => [...a, ...b]),
  ]);
  const away = new Set(off.map((o) => o.userId));
  const map = new Map<string, string[]>();
  for (const { sectionId, userId } of placed) {
    if (away.has(userId)) continue;
    const list = map.get(sectionId) ?? [];
    if (!list.includes(userId)) list.push(userId);
    map.set(sectionId, list);
  }
  return map;
}
