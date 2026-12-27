import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@kg/db";
import { qrMenuItemSections, qrScreens, sections, sectionStaff, staffDayTeams, staffShifts } from "@kg/db/schema";
import { getBusinessDate } from "@kg/core/dates";
import { getQrSetting } from "./qr-setting";
import { cleanRowSections, handlerOf } from "./routing";

/**
 * The sections each person is in today (user id → section ids), from the Duty Roster: the day's
 * placing, else the section they are in every day (the Kitchen); none for someone on week off.
 * People who aren't on the roster are left out.
 */
export async function sectionsToday(): Promise<Map<string, string[]>> {
  const day = getBusinessDate();
  const [placed, always, off] = await Promise.all([
    db.select({ userId: staffDayTeams.userId, sectionId: staffDayTeams.sectionId }).from(staffDayTeams).where(eq(staffDayTeams.businessDate, day)),
    db.select({ userId: sectionStaff.userId, sectionId: sectionStaff.sectionId }).from(sectionStaff),
    db
      .select({ userId: staffShifts.userId })
      .from(staffShifts)
      .where(and(eq(staffShifts.businessDate, day), eq(staffShifts.shift, "WEEK_OFF"))),
  ]);
  const away = new Set(off.map((o) => o.userId));
  const hasDay = new Set(placed.map((p) => p.userId));
  const map = new Map<string, string[]>(off.map((o) => [o.userId, []]));
  for (const { userId, sectionId } of [...placed, ...always.filter((a) => !hasDay.has(a.userId))]) {
    if (!away.has(userId)) map.set(userId, [...(map.get(userId) ?? []), sectionId]);
  }
  return map;
}

/** The same, with a section another one takes orders for counted as that one: Kitchen staff work the Lobby's orders. */
export async function orderSectionsToday(): Promise<Map<string, string[]>> {
  const [today, { handledBy }, all] = await Promise.all([sectionsToday(), getQrSetting(), activeSections()]);
  const active = new Set(all.map((x) => x.id));
  return new Map([...today].map(([user, ids]) => [user, [...new Set(ids.map((id) => handlerOf(id, handledBy, active)!))]]));
}

export type SectionOption = { id: string; name: string };

/** Sections in use, by name. */
export async function activeSections(): Promise<SectionOption[]> {
  return db.select({ id: sections.id, name: sections.name }).from(sections).where(eq(sections.isActive, true)).orderBy(sections.name);
}

/** The sections with their own QR orders: the ones that serve a screen or make a menu item, or take orders for one that does. */
export async function qrSections(): Promise<SectionOption[]> {
  const [all, screens, makers, { handledBy }] = await Promise.all([
    activeSections(),
    db.select({ main: qrScreens.serveSectionId, rows: qrScreens.rowSections }).from(qrScreens).where(eq(qrScreens.isActive, true)),
    db.selectDistinct({ id: qrMenuItemSections.sectionId }).from(qrMenuItemSections),
    getQrSetting(),
  ]);
  const active = new Set(all.map((x) => x.id));
  const via = (id: string | null) => handlerOf(id, handledBy, active);
  const used = new Set([...makers.map((m) => via(m.id)), ...screens.flatMap((x) => [x.main, ...cleanRowSections(x.rows).map((r) => r.sectionId)])]);
  return all.filter((x) => used.has(x.id));
}
