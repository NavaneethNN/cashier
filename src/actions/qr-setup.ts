"use server";

import { randomBytes } from "node:crypto";
import { and, eq, max, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@/db";
import { appSettings, qrCategories, qrMenuItemProducts, qrMenuItems, qrScreens, qrShows, sections } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { auditStatement } from "@/lib/audit";
import { assertPermission } from "@/lib/auth/dal";
import { parseAmount } from "@/lib/cash";
import { getQrSetting } from "@/lib/data/qr-setting";
import { getQrShows } from "@/lib/data/qr";
import { addDays, isIsoDate } from "@/lib/dates";
import { QrInputError } from "@/lib/qr/errors";
import { formatSeatLayout, parseSeatLayout } from "@/lib/qr/seats";
import { QR_SETTING_KEY } from "@/lib/qr/settings";
import { parseShowTimes } from "@/lib/qr/show-times";
import { parseQuantity, toDbQuantity } from "@/lib/quantity";
import { fieldErrorsOf, uuidSchema } from "@/lib/validation";

/*
 * QR ordering setup: the Settings switch, Admin → QR menu and Admin → Screens and shows.
 * Setup is shared by real and test mode (like products), so its audit rows go to the real log.
 */

function parsed<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(r.error));
  return r.data;
}

/** Runs pure QR rules, turning their messages into ones the user sees. */
function rule<T>(fn: () => T, field?: string): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof QrInputError) throw new UserError(e.message, field ? { [field]: e.message } : undefined);
    throw e;
  }
}

const done = (message: string): ActionResult => {
  refresh();
  return { ok: true, message };
};

const nameText = (maxLen: number, what: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter a ${what}`)
    .max(maxLen, `At most ${maxLen} characters`)
    .transform((v) => v.replace(/\s+/g, " "));

async function sectionExists(id: string | null) {
  if (!id) return;
  const [row] = await db.select({ id: sections.id }).from(sections).where(eq(sections.id, id));
  if (!row) throw new UserError("That section no longer exists. Reload the page.");
}

/* ---------------------------------------------------------------- */
/* Settings                                                          */
/* ---------------------------------------------------------------- */

/**
 * Admin → Settings → QR ordering: shows or hides the QR pages for roles that open them. Turning it
 * off also stops guests ordering (the other choices are kept for next time).
 */
export async function setQrOrdering(input: { enabled: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("settings");
    const { enabled } = parsed(z.object({ enabled: z.boolean() }), input);
    const current = await getQrSetting();
    if (current.enabled === enabled) return { ok: true };
    const value = {
      enabled,
      guestsCanOrder: enabled ? current.guestsCanOrder : false,
      deliveries: current.deliveries,
      windows: current.windows,
      since: new Date().toISOString(),
      byName: session.fullName,
    };
    await atomic([
      db
        .insert(appSettings)
        .values({ key: QR_SETTING_KEY, value, updatedBy: session.userId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: session.userId, updatedAt: new Date() } }),
      auditStatement({ userId: session.userId, action: "QR_SETTING", entityType: "settings", entityId: QR_SETTING_KEY, newValue: { enabled } }),
    ]);
    return done(enabled ? "QR ordering pages: on" : "QR ordering: off");
  });
}

/* ---------------------------------------------------------------- */
/* QR menu: categories                                               */
/* ---------------------------------------------------------------- */

const categorySchema = z.object({ id: uuidSchema.optional(), name: nameText(60, "name") });

export async function saveQrCategory(input: z.input<typeof categorySchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_menu");
    const v = parsed(categorySchema, input);
    const [clash] = await db
      .select({ id: qrCategories.id })
      .from(qrCategories)
      .where(and(sql`lower(${qrCategories.name}) = lower(${v.name})`, v.id ? ne(qrCategories.id, v.id) : undefined));
    if (clash) throw new UserError("A category with this name already exists.", { name: "Name already in use" });
    if (v.id) {
      const [cur] = await db.select().from(qrCategories).where(eq(qrCategories.id, v.id));
      if (!cur) throw new UserError("This category no longer exists. Reload the page.");
      if (cur.name === v.name) throw new UserError("Nothing changed.");
      await atomic([
        db.update(qrCategories).set({ name: v.name }).where(eq(qrCategories.id, v.id)),
        auditStatement({ userId: session.userId, action: "QR_CATEGORY_RENAMED", entityType: "qr_category", entityId: v.id, oldValue: { name: cur.name }, newValue: { name: v.name } }),
      ]);
      return done("Category renamed.");
    }
    const [{ top }] = await db.select({ top: max(qrCategories.displayOrder) }).from(qrCategories);
    const [row] = await db
      .insert(qrCategories)
      .values({ name: v.name, displayOrder: (top ?? 0) + 1 })
      .returning({ id: qrCategories.id });
    await atomic([auditStatement({ userId: session.userId, action: "QR_CATEGORY_CREATED", entityType: "qr_category", entityId: row!.id, newValue: { name: v.name } })]);
    return done("Category added.");
  });
}

/** Moves a category one place up or down the guest menu. */
export async function moveQrCategory(input: { id: string; direction: "up" | "down" }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_menu");
    const v = parsed(z.object({ id: uuidSchema, direction: z.enum(["up", "down"]) }), input);
    const all = await db.select({ id: qrCategories.id, name: qrCategories.name }).from(qrCategories).orderBy(qrCategories.displayOrder, qrCategories.name);
    const i = all.findIndex((c) => c.id === v.id);
    const j = v.direction === "up" ? i - 1 : i + 1;
    if (i < 0) throw new UserError("This category no longer exists. Reload the page.");
    if (j < 0 || j >= all.length) return { ok: true };
    [all[i], all[j]] = [all[j]!, all[i]!];
    await atomic([
      ...all.map((c, n) => db.update(qrCategories).set({ displayOrder: n + 1 }).where(eq(qrCategories.id, c.id))),
      auditStatement({ userId: session.userId, action: "QR_CATEGORIES_REORDERED", entityType: "qr_category", newValue: { order: all.map((c) => c.name) } }),
    ]);
    return done("Order saved.");
  });
}

/** Hides a category (and its items) from guests, or shows it again. */
export async function setQrCategoryActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_menu");
    const v = parsed(z.object({ id: uuidSchema, active: z.boolean() }), input);
    const [cur] = await db.select().from(qrCategories).where(eq(qrCategories.id, v.id));
    if (!cur) throw new UserError("This category no longer exists. Reload the page.");
    if (cur.isActive === v.active) return { ok: true };
    await atomic([
      db.update(qrCategories).set({ isActive: v.active }).where(eq(qrCategories.id, v.id)),
      auditStatement({
        userId: session.userId,
        action: v.active ? "QR_CATEGORY_RESTORED" : "QR_CATEGORY_HIDDEN",
        entityType: "qr_category",
        entityId: v.id,
        newValue: { name: cur.name },
      }),
    ]);
    return done(v.active ? `${cur.name} is back on the menu.` : `${cur.name} is hidden from guests.`);
  });
}

/* ---------------------------------------------------------------- */
/* QR menu: items                                                    */
/* ---------------------------------------------------------------- */

const itemSchema = z.object({
  id: uuidSchema.optional(),
  categoryId: uuidSchema,
  name: nameText(80, "name"),
  description: z.string().trim().max(200, "At most 200 characters"),
  price: z.string(),
  isVeg: z.boolean(),
  prepSectionId: uuidSchema.nullable(),
  products: z.array(z.object({ productId: uuidSchema, quantity: z.string() })).max(10, "At most 10 products"),
});
export type QrItemInput = z.input<typeof itemSchema>;

export async function saveQrMenuItem(input: QrItemInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_menu");
    const v = parsed(itemSchema, input);
    const price = parseAmount(v.price);
    if (!price.ok || v.price.trim() === "") throw new UserError("Please correct the highlighted fields.", { price: price.ok ? "Enter the price" : price.error });
    if (price.value > 10_000_000) throw new UserError("Please correct the highlighted fields.", { price: "Too large" });
    const links: { productId: string; quantity: number }[] = [];
    for (const [n, p] of v.products.entries()) {
      const q = parseQuantity(p.quantity);
      if (!q.ok || q.value <= 0) throw new UserError("Please correct the highlighted fields.", { [`products.${n}`]: q.ok ? "More than 0" : q.error });
      if (links.some((l) => l.productId === p.productId)) throw new UserError("A product is listed twice.", { [`products.${n}`]: "Listed twice" });
      links.push({ productId: p.productId, quantity: q.value });
    }
    const [cat] = await db.select({ id: qrCategories.id }).from(qrCategories).where(eq(qrCategories.id, v.categoryId));
    if (!cat) throw new UserError("That category no longer exists. Reload the page.");
    await sectionExists(v.prepSectionId);
    const [clash] = await db
      .select({ id: qrMenuItems.id })
      .from(qrMenuItems)
      .where(and(sql`lower(${qrMenuItems.name}) = lower(${v.name})`, v.id ? ne(qrMenuItems.id, v.id) : undefined));
    if (clash) throw new UserError("An item with this name already exists.", { name: "Name already in use" });

    const values = {
      categoryId: v.categoryId,
      name: v.name,
      description: v.description || null,
      pricePaise: price.value,
      isVeg: v.isVeg,
      prepSectionId: v.prepSectionId,
    };
    const after = { ...values, products: links };
    const linkRows = (menuItemId: string) => links.map((l) => ({ menuItemId, productId: l.productId, quantity: toDbQuantity(l.quantity) }));

    if (v.id) {
      const id = v.id;
      const [cur] = await db.select().from(qrMenuItems).where(eq(qrMenuItems.id, id));
      if (!cur) throw new UserError("This item no longer exists. Reload the page.");
      const curLinks = await db.select().from(qrMenuItemProducts).where(eq(qrMenuItemProducts.menuItemId, id));
      const before = {
        categoryId: cur.categoryId,
        name: cur.name,
        description: cur.description,
        pricePaise: cur.pricePaise,
        isVeg: cur.isVeg,
        prepSectionId: cur.prepSectionId,
        products: curLinks.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
      };
      if (JSON.stringify(before) === JSON.stringify(after)) throw new UserError("Nothing changed.");
      await atomic([
        db.update(qrMenuItems).set(values).where(eq(qrMenuItems.id, id)),
        db.delete(qrMenuItemProducts).where(eq(qrMenuItemProducts.menuItemId, id)),
        ...(links.length ? [db.insert(qrMenuItemProducts).values(linkRows(id))] : []),
        auditStatement({ userId: session.userId, action: "QR_ITEM_UPDATED", entityType: "qr_menu_item", entityId: id, oldValue: before, newValue: after }),
      ]);
      return done(`${v.name} saved.`);
    }
    const [{ top }] = await db.select({ top: max(qrMenuItems.displayOrder) }).from(qrMenuItems).where(eq(qrMenuItems.categoryId, v.categoryId));
    const id = crypto.randomUUID();
    await atomic([
      db.insert(qrMenuItems).values({ id, ...values, displayOrder: (top ?? 0) + 1 }),
      ...(links.length ? [db.insert(qrMenuItemProducts).values(linkRows(id))] : []),
      auditStatement({ userId: session.userId, action: "QR_ITEM_CREATED", entityType: "qr_menu_item", entityId: id, newValue: after }),
    ]);
    return done(`${v.name} added.`);
  });
}

/** The quick sold-out switch: guests see a sold-out item greyed out and can't add it. */
export async function setQrItemAvailable(input: { id: string; available: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_menu");
    const v = parsed(z.object({ id: uuidSchema, available: z.boolean() }), input);
    const [cur] = await db.select({ name: qrMenuItems.name, isAvailable: qrMenuItems.isAvailable }).from(qrMenuItems).where(eq(qrMenuItems.id, v.id));
    if (!cur) throw new UserError("This item no longer exists. Reload the page.");
    if (cur.isAvailable === v.available) return { ok: true };
    await atomic([
      db.update(qrMenuItems).set({ isAvailable: v.available }).where(eq(qrMenuItems.id, v.id)),
      auditStatement({ userId: session.userId, action: v.available ? "QR_ITEM_BACK_IN_STOCK" : "QR_ITEM_SOLD_OUT", entityType: "qr_menu_item", entityId: v.id, newValue: { name: cur.name } }),
    ]);
    return done(v.available ? `${cur.name} is available again.` : `${cur.name} is sold out.`);
  });
}

/** Archives an item (off the guest menu, kept for past orders), or brings it back. */
export async function setQrItemActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_menu");
    const v = parsed(z.object({ id: uuidSchema, active: z.boolean() }), input);
    const [cur] = await db.select({ name: qrMenuItems.name, isActive: qrMenuItems.isActive }).from(qrMenuItems).where(eq(qrMenuItems.id, v.id));
    if (!cur) throw new UserError("This item no longer exists. Reload the page.");
    if (cur.isActive === v.active) return { ok: true };
    await atomic([
      db.update(qrMenuItems).set({ isActive: v.active }).where(eq(qrMenuItems.id, v.id)),
      auditStatement({ userId: session.userId, action: v.active ? "QR_ITEM_RESTORED" : "QR_ITEM_ARCHIVED", entityType: "qr_menu_item", entityId: v.id, newValue: { name: cur.name } }),
    ]);
    return done(v.active ? `${cur.name} is back on the menu.` : `${cur.name} archived.`);
  });
}

/* ---------------------------------------------------------------- */
/* Screens                                                           */
/* ---------------------------------------------------------------- */

/** A new random QR token: 16 bytes, URL-safe (22 characters). */
const newToken = () => randomBytes(16).toString("base64url");

const screenSchema = z.object({
  id: uuidSchema.optional(),
  name: nameText(40, "name"),
  seats: z.string().max(400, "Too long"),
  serveSectionId: uuidSchema.nullable(),
});
export type QrScreenInput = z.input<typeof screenSchema>;

export async function saveQrScreen(input: QrScreenInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_screens");
    const v = parsed(screenSchema, input);
    const seatRows = rule(() => parseSeatLayout(v.seats), "seats");
    await sectionExists(v.serveSectionId);
    const [clash] = await db
      .select({ id: qrScreens.id })
      .from(qrScreens)
      .where(and(sql`lower(${qrScreens.name}) = lower(${v.name})`, v.id ? ne(qrScreens.id, v.id) : undefined));
    if (clash) throw new UserError("A screen with this name already exists.", { name: "Name already in use" });
    const after = { name: v.name, seats: formatSeatLayout(seatRows), serveSectionId: v.serveSectionId };
    if (v.id) {
      const id = v.id;
      const [cur] = await db.select().from(qrScreens).where(eq(qrScreens.id, id));
      if (!cur) throw new UserError("This screen no longer exists. Reload the page.");
      const before = { name: cur.name, seats: formatSeatLayout(cur.seatRows as { row: string; seats: number }[]), serveSectionId: cur.serveSectionId };
      if (JSON.stringify(before) === JSON.stringify(after)) throw new UserError("Nothing changed.");
      await atomic([
        db.update(qrScreens).set({ name: v.name, seatRows, serveSectionId: v.serveSectionId }).where(eq(qrScreens.id, id)),
        auditStatement({ userId: session.userId, action: "QR_SCREEN_UPDATED", entityType: "qr_screen", entityId: id, oldValue: before, newValue: after }),
      ]);
      return done(`${v.name} saved.`);
    }
    const [{ top }] = await db.select({ top: max(qrScreens.displayOrder) }).from(qrScreens);
    const id = crypto.randomUUID();
    await atomic([
      db.insert(qrScreens).values({ id, name: v.name, token: newToken(), seatRows, serveSectionId: v.serveSectionId, displayOrder: (top ?? 0) + 1 }),
      auditStatement({ userId: session.userId, action: "QR_SCREEN_CREATED", entityType: "qr_screen", entityId: id, newValue: after }),
    ]);
    return done(`${v.name} added. Print its QR code from the screen card.`);
  });
}

/** Archives a screen (its QR code stops taking orders) or brings it back. */
export async function setQrScreenActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_screens");
    const v = parsed(z.object({ id: uuidSchema, active: z.boolean() }), input);
    const [cur] = await db.select({ name: qrScreens.name, isActive: qrScreens.isActive }).from(qrScreens).where(eq(qrScreens.id, v.id));
    if (!cur) throw new UserError("This screen no longer exists. Reload the page.");
    if (cur.isActive === v.active) return { ok: true };
    await atomic([
      db.update(qrScreens).set({ isActive: v.active }).where(eq(qrScreens.id, v.id)),
      auditStatement({ userId: session.userId, action: v.active ? "QR_SCREEN_RESTORED" : "QR_SCREEN_ARCHIVED", entityType: "qr_screen", entityId: v.id, newValue: { name: cur.name } }),
    ]);
    return done(v.active ? `${cur.name} is back in use.` : `${cur.name} archived: its QR code no longer takes orders.`);
  });
}

/** Gives a screen a new QR code: the old printed code stops working (for a lost or copied code). */
export async function replaceQrScreenCode(input: { id: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_screens");
    const v = parsed(z.object({ id: uuidSchema }), input);
    const [cur] = await db.select({ name: qrScreens.name }).from(qrScreens).where(eq(qrScreens.id, v.id));
    if (!cur) throw new UserError("This screen no longer exists. Reload the page.");
    await atomic([
      db.update(qrScreens).set({ token: newToken() }).where(eq(qrScreens.id, v.id)),
      auditStatement({ userId: session.userId, action: "QR_SCREEN_CODE_REPLACED", entityType: "qr_screen", entityId: v.id, newValue: { name: cur.name } }),
    ]);
    return done(`${cur.name} has a new QR code. Print it and replace the old one.`);
  });
}

/* ---------------------------------------------------------------- */
/* Shows                                                             */
/* ---------------------------------------------------------------- */

const showSchema = z.object({
  id: uuidSchema.optional(),
  screenId: uuidSchema,
  businessDate: z.string().refine(isIsoDate, "Invalid date"),
  title: nameText(80, "film name"),
  start: z.string().max(5),
  interval: z.string().max(5),
  end: z.string().max(5),
});
export type QrShowInput = z.input<typeof showSchema>;

const describeShow = (s: { title: string; startsAt: Date; intervalAt: Date | null; endsAt: Date }) => ({
  title: s.title,
  startsAt: s.startsAt.toISOString(),
  intervalAt: s.intervalAt?.toISOString() ?? null,
  endsAt: s.endsAt.toISOString(),
});

/** Overlapping shows on one screen are almost always a typing mistake. */
async function assertNoOverlap(screenId: string, startsAt: Date, endsAt: Date, exceptId?: string) {
  const [clash] = await db
    .select({ title: qrShows.title })
    .from(qrShows)
    .where(
      and(
        eq(qrShows.screenId, screenId),
        eq(qrShows.isCancelled, false),
        sql`${qrShows.startsAt} < ${endsAt.toISOString()} AND ${qrShows.endsAt} > ${startsAt.toISOString()}`,
        exceptId ? ne(qrShows.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  if (clash) throw new UserError(`This overlaps ${clash.title} on the same screen. Check the times.`, { start: "Overlaps another show" });
}

export async function saveQrShow(input: QrShowInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_screens");
    const v = parsed(showSchema, input);
    const times = rule(() => parseShowTimes(v.businessDate, { start: v.start, interval: v.interval, end: v.end }), "start");
    const [screen] = await db.select({ id: qrScreens.id, isActive: qrScreens.isActive }).from(qrScreens).where(eq(qrScreens.id, v.screenId));
    if (!screen) throw new UserError("That screen no longer exists. Reload the page.");
    await assertNoOverlap(v.screenId, times.startsAt, times.endsAt, v.id);
    const values = { screenId: v.screenId, businessDate: v.businessDate, title: v.title, ...times };
    if (v.id) {
      const id = v.id;
      const [cur] = await db.select().from(qrShows).where(eq(qrShows.id, id));
      if (!cur) throw new UserError("This show no longer exists. Reload the page.");
      const before = { screenId: cur.screenId, ...describeShow(cur) };
      const after = { screenId: v.screenId, ...describeShow(values) };
      if (JSON.stringify(before) === JSON.stringify(after)) throw new UserError("Nothing changed.");
      await atomic([
        db.update(qrShows).set(values).where(eq(qrShows.id, id)),
        auditStatement({ userId: session.userId, action: "QR_SHOW_UPDATED", entityType: "qr_show", entityId: id, oldValue: before, newValue: after }),
      ]);
      return done(`${v.title} saved.`);
    }
    const id = crypto.randomUUID();
    await atomic([
      db.insert(qrShows).values({ id, ...values, createdBy: session.userId }),
      auditStatement({ userId: session.userId, action: "QR_SHOW_ADDED", entityType: "qr_show", entityId: id, newValue: { screenId: v.screenId, businessDate: v.businessDate, ...describeShow(values) } }),
    ]);
    return done(`${v.title} added.`);
  });
}

/** A cancelled show takes no new orders; orders already placed for it stay. */
export async function setQrShowCancelled(input: { id: string; cancelled: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_screens");
    const v = parsed(z.object({ id: uuidSchema, cancelled: z.boolean() }), input);
    const [cur] = await db.select().from(qrShows).where(eq(qrShows.id, v.id));
    if (!cur) throw new UserError("This show no longer exists. Reload the page.");
    if (cur.isCancelled === v.cancelled) return { ok: true };
    if (!v.cancelled) await assertNoOverlap(cur.screenId, cur.startsAt, cur.endsAt, cur.id);
    await atomic([
      db.update(qrShows).set({ isCancelled: v.cancelled }).where(eq(qrShows.id, v.id)),
      auditStatement({ userId: session.userId, action: v.cancelled ? "QR_SHOW_CANCELLED" : "QR_SHOW_RESTORED", entityType: "qr_show", entityId: v.id, newValue: describeShow(cur) }),
    ]);
    return done(v.cancelled ? `${cur.title} cancelled: it takes no more orders.` : `${cur.title} is back on.`);
  });
}

/** Deletes a show typed by mistake. */
export async function deleteQrShow(input: { id: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_screens");
    const v = parsed(z.object({ id: uuidSchema }), input);
    const [cur] = await db.select().from(qrShows).where(eq(qrShows.id, v.id));
    if (!cur) throw new UserError("This show no longer exists. Reload the page.");
    await atomic([
      db.delete(qrShows).where(eq(qrShows.id, v.id)),
      auditStatement({ userId: session.userId, action: "QR_SHOW_DELETED", entityType: "qr_show", entityId: v.id, oldValue: { screenId: cur.screenId, businessDate: cur.businessDate, ...describeShow(cur) } }),
    ]);
    return done(`${cur.title} deleted.`);
  });
}

/**
 * Copies the previous day's shows (not cancelled ones) onto a day, at the same clock times, for
 * screens that have no shows that day yet. Screens already set up for the day are left alone.
 */
export async function copyPreviousDayShows(input: { businessDate: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_screens");
    const { businessDate } = parsed(z.object({ businessDate: z.string().refine(isIsoDate, "Invalid date") }), input);
    const from = addDays(businessDate, -1);
    const [prev, today, activeScreens] = await Promise.all([
      getQrShows([from]),
      getQrShows([businessDate]),
      db.select({ id: qrScreens.id }).from(qrScreens).where(eq(qrScreens.isActive, true)),
    ]);
    const active = new Set(activeScreens.map((s) => s.id));
    const busy = new Set(today.map((s) => s.screenId));
    const copies = prev
      .filter((s) => !s.isCancelled && active.has(s.screenId) && !busy.has(s.screenId))
      .map((s) => ({
        id: crypto.randomUUID(),
        screenId: s.screenId,
        businessDate,
        title: s.title,
        startsAt: new Date(s.startsAt.getTime() + 86_400_000),
        intervalAt: s.intervalAt ? new Date(s.intervalAt.getTime() + 86_400_000) : null,
        endsAt: new Date(s.endsAt.getTime() + 86_400_000),
        createdBy: session.userId,
      }));
    if (copies.length === 0) {
      throw new UserError(prev.length === 0 ? "The previous day has no shows to copy." : "Every screen with shows the previous day already has shows today.");
    }
    await atomic([
      db.insert(qrShows).values(copies),
      auditStatement({ userId: session.userId, action: "QR_SHOWS_COPIED", entityType: "qr_show", newValue: { from, to: businessDate, shows: copies.length } }),
    ]);
    const skipped = new Set(prev.filter((s) => busy.has(s.screenId)).map((s) => s.screenId)).size;
    return done(`${copies.length} ${copies.length === 1 ? "show" : "shows"} copied${skipped ? `; ${skipped} ${skipped === 1 ? "screen was" : "screens were"} already set up and left as they are` : ""}.`);
  });
}
