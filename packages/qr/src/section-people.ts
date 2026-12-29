import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@kg/db";
import { qrMenuItems, qrMenuItemSections, qrScreens, sections, sectionStaff, staffDayTeams, staffShifts } from "@kg/db/schema";
import { getBusinessDate } from "@kg/core/dates";
import { dataTables } from "@kg/core/test-mode";
import { OPEN_STATUSES } from "./order-status";
import { getQrSetting } from "./qr-setting";
import { cleanRowSections, handlerOf, ownSections } from "./routing";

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

/** The same, with a section another one takes orders for counted as that one: Kitchen staff work the Lobby's orders. A section without deliveries counts as none. */
export async function orderSectionsToday(): Promise<Map<string, string[]>> {
  const [today, via] = await Promise.all([sectionsToday(), orderSectionsOf()]);
  return new Map([...today].map(([user, ids]) => [user, via(ids)]));
}

/** Turns sections into the ones whose Orders screen has their orders. */
async function orderSectionsOf(): Promise<(ids: readonly string[]) => string[]> {
  const [{ handledBy, noDeliveries }, all] = await Promise.all([getQrSetting(), activeSections()]);
  const active = new Set(all.map((x) => x.id));
  return (ids) => [...new Set(ids.filter((id) => !noDeliveries.includes(id)).map((id) => handlerOf(id, handledBy, active)!))];
}

/**
 * The sections whose orders someone gets: the ones their role is tied to, whatever the Duty Roster
 * says (but none on their week off), else the ones they are in today.
 */
export async function orderSectionsFinder(): Promise<(userId: string, tied: readonly string[]) => string[]> {
  const [today, via] = await Promise.all([sectionsToday(), orderSectionsOf()]);
  return (userId, tied) => via(ownSections(tied, today.get(userId)));
}

export type SectionOption = { id: string; name: string };

/** Sections in use, by name. */
export async function activeSections(): Promise<SectionOption[]> {
  return db.select({ id: sections.id, name: sections.name }).from(sections).where(eq(sections.isActive, true)).orderBy(sections.name);
}

/** Sections in use that take QR orders: all but the ones set to *No deliveries*. */
export async function deliverySections(): Promise<SectionOption[]> {
  const [all, { noDeliveries }] = await Promise.all([activeSections(), getQrSetting()]);
  return all.filter((x) => !noDeliveries.includes(x.id));
}

/**
 * Why these sections can't stop taking QR orders yet: a screen is served from one, or a menu item
 * is made nowhere else. Null when nothing needs them.
 */
export async function deliveryNeeds(ids: readonly string[], noDeliveries: readonly string[]): Promise<string | null> {
  if (ids.length === 0) return null;
  const [all, screens, makers] = await Promise.all([
    activeSections(),
    db
      .select({ name: qrScreens.name, main: qrScreens.serveSectionId, rows: qrScreens.rowSections })
      .from(qrScreens)
      .where(eq(qrScreens.isActive, true))
      .orderBy(qrScreens.name),
    db
      .select({ itemId: qrMenuItems.id, name: qrMenuItems.name, sectionId: qrMenuItemSections.sectionId })
      .from(qrMenuItemSections)
      .innerJoin(qrMenuItems, eq(qrMenuItems.id, qrMenuItemSections.menuItemId))
      .where(eq(qrMenuItems.isActive, true))
      .orderBy(qrMenuItems.name),
  ]);
  for (const id of ids) {
    const section = all.find((x) => x.id === id)?.name ?? "This section";
    const screen = screens.find((s) => s.main === id || cleanRowSections(s.rows).some((r) => r.sectionId === id));
    if (screen) return `${section} serves ${screen.name}. Pick another section for it in Admin → Screens first.`;
    const only = makers.find((m) => m.sectionId === id && !makers.some((x) => x.itemId === m.itemId && !noDeliveries.includes(x.sectionId)));
    if (only) return `${only.name} is made only in ${section}. Change where it is made in Admin → QR menu first.`;
  }
  return null;
}

/** The sections with their own QR orders: the ones that serve a screen or make a menu item, or take orders for one that does. One nothing uses any more stays while it has today's orders to finish. */
export async function qrSections(): Promise<SectionOption[]> {
  const { qrOrders, qrOrderParts } = await dataTables();
  const [all, screens, makers, { handledBy }, open] = await Promise.all([
    activeSections(),
    db.select({ main: qrScreens.serveSectionId, rows: qrScreens.rowSections }).from(qrScreens).where(eq(qrScreens.isActive, true)),
    db.selectDistinct({ id: qrMenuItemSections.sectionId }).from(qrMenuItemSections),
    getQrSetting(),
    db
      .selectDistinct({ serve: qrOrders.serveSectionId, part: qrOrderParts.sectionId })
      .from(qrOrders)
      .leftJoin(qrOrderParts, eq(qrOrderParts.orderId, qrOrders.id))
      .where(and(inArray(qrOrders.status, [...OPEN_STATUSES]), eq(qrOrders.businessDate, getBusinessDate()))),
  ]);
  const active = new Set(all.map((x) => x.id));
  const via = (id: string | null) => handlerOf(id, handledBy, active);
  const used = new Set([
    ...makers.map((m) => via(m.id)),
    ...screens.flatMap((x) => [x.main, ...cleanRowSections(x.rows).map((r) => r.sectionId)]),
    ...open.flatMap((o) => [via(o.serve), via(o.part)]),
  ]);
  return all.filter((x) => used.has(x.id));
}
