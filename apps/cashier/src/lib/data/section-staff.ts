import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@kg/db";
import { sectionStaff, users } from "@kg/db/schema";
import { fixedSections, type SectionRef, type StaffMember } from "@/lib/allocation";
import { isStaffAccount, staffRank } from "@/lib/data/staff-filter";

/** A section the admin staffs for every day (the Kitchen) and its people (active staff only). */
export type FixedTeam = { section: SectionRef; members: StaffMember[] };

/**
 * The admin's every-day staff of each fixed section (the Kitchen), in section order.
 * `sections`: the active sections (as the duty sheets see them).
 */
export async function getFixedTeams(sections: SectionRef[]): Promise<FixedTeam[]> {
  const fixed = fixedSections(sections);
  if (fixed.length === 0) return [];
  const rows = await db
    .select({ sectionId: sectionStaff.sectionId, id: users.id, code: users.username, fullName: users.fullName, role: staffRank })
    .from(sectionStaff)
    .innerJoin(users, eq(users.id, sectionStaff.userId))
    .where(and(eq(users.isActive, true), isStaffAccount()))
    .orderBy(asc(users.fullName));
  return fixed.map((section) => ({
    section,
    members: rows
      .filter((r) => r.sectionId === section.id)
      .map(({ id, code, fullName, role }) => ({ id, code, fullName, role: role as StaffMember["role"] })),
  }));
}

/** Everyone the admin keeps in a fixed section (the Kitchen), by user id → section ids. */
export function fixedSectionsOf(teams: FixedTeam[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const t of teams) for (const m of t.members) map.set(m.id, [...(map.get(m.id) ?? []), t.section.id]);
  return map;
}
