"use server";

import { and, eq, gte, inArray, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@/db";
import { auditLogs, sectionAssignments, sections, sectionStaff, staffDayTeams, users } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { fixedSections } from "@/lib/allocation";
import { assertAdmin } from "@/lib/auth/dal";
import { getBusinessDate } from "@/lib/dates";
import { uuidSchema } from "@/lib/validation";

const schema = z.object({ sectionId: uuidSchema, userIds: z.array(uuidSchema).max(500) });

/**
 * Sets who works in a fixed section (the Kitchen) every day: the admin's list,
 * kept until the admin changes it. The people on it count the section every day
 * except their week off; TLs do not allocate it. Anyone added leaves the Lobby /
 * Gold teams from today on (Kitchen staff are not on those sheets).
 */
export async function setSectionStaff(input: z.input<typeof schema>): Promise<ActionResult<{ added: number; removed: number }>> {
  return runAction(async () => {
    const session = await assertAdmin();
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw new UserError("Invalid request. Reload the page and try again.");
    const { sectionId } = parsed.data;
    const wanted = [...new Set(parsed.data.userIds)];

    const all = await db.select({ id: sections.id, slug: sections.slug, name: sections.name, isActive: sections.isActive }).from(sections);
    const section = fixedSections(all.filter((s) => s.isActive)).find((s) => s.id === sectionId);
    if (!section) throw new UserError("This section is staffed on the daily duty sheets, not here.");

    const [people, current] = await Promise.all([
      wanted.length
        ? db
            .select({ id: users.id, fullName: users.fullName })
            .from(users)
            .where(and(inArray(users.id, wanted), eq(users.isActive, true), ne(users.role, "ADMIN")))
        : Promise.resolve([]),
      db
        .select({ id: users.id, fullName: users.fullName, isActive: users.isActive })
        .from(sectionStaff)
        .innerJoin(users, eq(users.id, sectionStaff.userId))
        .where(eq(sectionStaff.sectionId, sectionId)),
    ]);
    if (people.length !== wanted.length) throw new UserError("Someone on the list is no longer active staff. Reload the page.");

    const before = new Set(current.map((p) => p.id));
    const added = people.filter((p) => !before.has(p.id));
    // The editor lists active staff only: a disabled member it never showed is not removed by a save.
    const removed = current.filter((p) => p.isActive && !wanted.includes(p.id));
    if (added.length === 0 && removed.length === 0) return { ok: true, data: { added: 0, removed: 0 } };

    const names = (list: { fullName: string }[]) => list.map((p) => p.fullName).sort((a, b) => a.localeCompare(b));
    await atomic([
      ...(removed.length
        ? [db.delete(sectionStaff).where(and(eq(sectionStaff.sectionId, sectionId), inArray(sectionStaff.userId, removed.map((p) => p.id))))]
        : []),
      ...(added.length
        ? [
            db
              .insert(sectionStaff)
              .values(added.map((p) => ({ sectionId, userId: p.id, addedBy: session.userId })))
              .onConflictDoNothing(),
            db
              .delete(staffDayTeams)
              .where(and(inArray(staffDayTeams.userId, added.map((p) => p.id)), gte(staffDayTeams.businessDate, getBusinessDate()))),
            // Nor do they count another section from the day sheets, from today on.
            db
              .delete(sectionAssignments)
              .where(
                and(
                  inArray(sectionAssignments.userId, added.map((p) => p.id)),
                  gte(sectionAssignments.businessDate, getBusinessDate()),
                  ne(sectionAssignments.sectionId, sectionId),
                ),
              ),
          ]
        : []),
      db.insert(auditLogs).values({
        userId: session.userId,
        action: "SECTION_STAFF_UPDATED",
        entityType: "section",
        entityId: sectionId,
        oldValue: { staff: names(current.filter((p) => p.isActive)) },
        newValue: { section: section.name, staff: names(people), added: names(added), removed: names(removed) },
      }),
    ]);
    refresh();
    return { ok: true, data: { added: added.length, removed: removed.length } };
  });
}
