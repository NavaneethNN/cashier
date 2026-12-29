"use server";

import { randomBytes } from "node:crypto";
import { and, eq, inArray, max, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@kg/db";
import {
  qrCategories,
  qrMenuItemProducts,
  qrMenuItems,
  qrMenuItemSections,
  qrMenuItemSizes,
  qrMenuPhotos,
  qrScreens,
  qrShows,
  REAL_TABLES,
  sections,
  TEST_TABLES,
} from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditStatement } from "@kg/core/audit";
import { assertPermission } from "@/lib/auth/dal";
import { parseAmount } from "@kg/core/cash";
import { getQrSetting, qrSettingWrite } from "@kg/qr/qr-setting";
import { getQrShows } from "@/lib/data/qr";
import { sameSections } from "@/lib/qr/made-in";
import { addDays, isIsoDate } from "@kg/core/dates";
import { QrInputError } from "@kg/qr/errors";
import { checkRowSections, cleanRowSections } from "@kg/qr/routing";
import { cleanBlockedSeats, cleanSeatRows, formatBlockedSeats, formatSeatLayout, parseBlockedSeats, parseSeatLayout } from "@kg/qr/seats";
import { parseShowTimes } from "@kg/qr/show-times";
import { parseQuantity, toDbQuantity } from "@kg/core/quantity";
import { fieldErrorsOf, uuidSchema } from "@/lib/validation";

/*
 * QR ordering setup: the Settings switch, Admin → QR menu and Admin → Screens.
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

async function sectionsExist(ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id) => id !== null))];
  if (wanted.length === 0) return;
  const rows = await db.select({ id: sections.id }).from(sections).where(inArray(sections.id, wanted));
  if (rows.length !== wanted.length) throw new UserError("A section you picked no longer exists. Reload the page.");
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
    await atomic([
      ...qrSettingWrite(current, { enabled, guestsCanOrder: enabled ? current.guestsCanOrder : false }, session, "QR_SETTING", {
        oldValue: { enabled: current.enabled },
        newValue: { enabled },
      }),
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
        auditStatement({
          userId: session.userId,
          action: "QR_CATEGORY_RENAMED",
          entityType: "qr_category",
          entityId: v.id,
          oldValue: { name: cur.name },
          newValue: { name: v.name },
        }),
      ]);
      return done("Category renamed.");
    }
    const [{ top }] = await db.select({ top: max(qrCategories.displayOrder) }).from(qrCategories);
    const id = crypto.randomUUID();
    await atomic([
      db.insert(qrCategories).values({ id, name: v.name, displayOrder: (top ?? 0) + 1 }),
      auditStatement({ userId: session.userId, action: "QR_CATEGORY_CREATED", entityType: "qr_category", entityId: id, newValue: { name: v.name } }),
    ]);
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
      ...all.map((c, n) =>
        db
          .update(qrCategories)
          .set({ displayOrder: n + 1 })
          .where(eq(qrCategories.id, c.id)),
      ),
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
  photoId: uuidSchema.nullable(),
  /** The sections that make it; none ticked means every section does. */
  sectionIds: z.array(uuidSchema).max(30),
  /** Sizes with their own prices, in order. None: `price` is the item's price. */
  sizes: z
    .array(z.object({ id: uuidSchema.optional(), name: z.string().trim().max(30, "At most 30 characters"), price: z.string(), stockFactor: z.string() }))
    .max(8, "At most 8 sizes"),
  /** Most sold by QR in a business day ("" for no limit); it shows as sold out after that. */
  dailyLimit: z
    .string()
    .trim()
    .regex(/^\d{0,5}$/, "A whole number, or empty")
    .optional(),
  products: z.array(z.object({ productId: uuidSchema, quantity: z.string() })).max(10, "At most 10 products"),
});
export type QrItemInput = z.input<typeof itemSchema>;

export async function saveQrMenuItem(input: QrItemInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_menu");
    const v = parsed(itemSchema, input);
    const fix = (errors: Record<string, string>) => new UserError("Please correct the highlighted fields.", errors);
    const priceOf = (text: string, field: string) => {
      const price = parseAmount(text);
      if (!price.ok || text.trim() === "") throw fix({ [field]: price.ok ? "Enter the price" : price.error });
      if (price.value > 10_000_000) throw fix({ [field]: "Too large" });
      return price.value;
    };
    const sizes: { id: string; name: string; pricePaise: number; stockFactor: number }[] = [];
    for (const [n, z] of v.sizes.entries()) {
      const name = z.name.replace(/\s+/g, " ");
      if (!name) throw fix({ [`sizes.${n}`]: "Name the size" });
      if (sizes.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw fix({ [`sizes.${n}`]: "Listed twice" });
      const factor = parseQuantity(z.stockFactor.trim() || "1");
      if (!factor.ok || factor.value <= 0) throw fix({ [`sizes.${n}.stock`]: factor.ok ? "More than 0" : factor.error });
      sizes.push({ id: z.id ?? crypto.randomUUID(), name, pricePaise: priceOf(z.price, `sizes.${n}.price`), stockFactor: factor.value });
    }
    if (sizes.length === 1) throw fix({ "sizes.0": "Add a second size, or remove this one" });
    const pricePaise = sizes.length ? Math.min(...sizes.map((x) => x.pricePaise)) : priceOf(v.price, "price");
    const links: { productId: string; quantity: number }[] = [];
    for (const [n, p] of v.products.entries()) {
      const q = parseQuantity(p.quantity);
      if (!q.ok || q.value <= 0) throw new UserError("Please correct the highlighted fields.", { [`products.${n}`]: q.ok ? "More than 0" : q.error });
      if (links.some((l) => l.productId === p.productId)) throw new UserError("A product is listed twice.", { [`products.${n}`]: "Listed twice" });
      links.push({ productId: p.productId, quantity: q.value });
    }
    const [cat] = await db.select({ id: qrCategories.id }).from(qrCategories).where(eq(qrCategories.id, v.categoryId));
    if (!cat) throw new UserError("That category no longer exists. Reload the page.");
    const sectionIds = [...new Set(v.sectionIds)].sort();
    await sectionsExist(sectionIds);
    const { noDeliveries } = await getQrSetting();
    if (sectionIds.length > 0 && sectionIds.every((id) => noDeliveries.includes(id)))
      throw new UserError("Pick a section that takes QR orders: this one is set to No deliveries in Settings.");
    if (v.photoId) {
      const [photo] = await db.select({ id: qrMenuPhotos.id }).from(qrMenuPhotos).where(eq(qrMenuPhotos.id, v.photoId));
      if (!photo) throw new UserError("The photo is gone. Add it again.");
    }
    const [clash] = await db
      .select({ id: qrMenuItems.id })
      .from(qrMenuItems)
      .where(and(sql`lower(${qrMenuItems.name}) = lower(${v.name})`, v.id ? ne(qrMenuItems.id, v.id) : undefined));
    if (clash) throw new UserError("An item with this name already exists.", { name: "Name already in use" });

    const values = {
      categoryId: v.categoryId,
      name: v.name,
      description: v.description || null,
      pricePaise,
      isVeg: v.isVeg,
      photoId: v.photoId,
      dailyLimit: v.dailyLimit ? Number(v.dailyLimit) : null,
    };
    const after = { ...values, sectionIds, sizes, products: links };
    const sectionRows = (menuItemId: string) => sectionIds.map((sectionId) => ({ menuItemId, sectionId }));
    const sizeRow = (menuItemId: string, n: number) => ({
      ...sizes[n]!,
      menuItemId,
      stockFactor: toDbQuantity(sizes[n]!.stockFactor),
      displayOrder: n + 1,
      isActive: true,
    });
    const linkRows = (menuItemId: string) => links.map((l) => ({ menuItemId, productId: l.productId, quantity: toDbQuantity(l.quantity) }));

    if (v.id) {
      const id = v.id;
      const [cur] = await db.select().from(qrMenuItems).where(eq(qrMenuItems.id, id));
      if (!cur) throw new UserError("This item no longer exists. Reload the page.");
      const [curLinks, curSections, allSizes] = await Promise.all([
        db.select().from(qrMenuItemProducts).where(eq(qrMenuItemProducts.menuItemId, id)),
        db.select().from(qrMenuItemSections).where(eq(qrMenuItemSections.menuItemId, id)),
        db.select().from(qrMenuItemSizes).where(eq(qrMenuItemSizes.menuItemId, id)).orderBy(qrMenuItemSizes.displayOrder),
      ]);
      const known = new Set(allSizes.map((x) => x.id));
      if (v.sizes.some((x) => x.id && !known.has(x.id))) throw new UserError("The sizes of this item changed. Reload the page.");
      const before = {
        categoryId: cur.categoryId,
        name: cur.name,
        description: cur.description,
        pricePaise: cur.pricePaise,
        isVeg: cur.isVeg,
        photoId: cur.photoId,
        dailyLimit: cur.dailyLimit,
        sectionIds: curSections.map((x) => x.sectionId).sort(),
        sizes: allSizes.filter((x) => x.isActive).map((x) => ({ id: x.id, name: x.name, pricePaise: x.pricePaise, stockFactor: Number(x.stockFactor) })),
        products: curLinks.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
      };
      if (JSON.stringify(before) === JSON.stringify(after)) throw new UserError("Nothing changed.");
      await atomic([
        db.update(qrMenuItems).set(values).where(eq(qrMenuItems.id, id)),
        db.delete(qrMenuItemProducts).where(eq(qrMenuItemProducts.menuItemId, id)),
        ...(links.length ? [db.insert(qrMenuItemProducts).values(linkRows(id))] : []),
        db.delete(qrMenuItemSections).where(eq(qrMenuItemSections.menuItemId, id)),
        ...(sectionIds.length ? [db.insert(qrMenuItemSections).values(sectionRows(id))] : []),
        // Sizes taken off are kept, hidden, for the orders that used them.
        db.update(qrMenuItemSizes).set({ isActive: false }).where(eq(qrMenuItemSizes.menuItemId, id)),
        ...sizes.map((x, n) => {
          const row = sizeRow(id, n);
          return known.has(x.id) ? db.update(qrMenuItemSizes).set(row).where(eq(qrMenuItemSizes.id, x.id)) : db.insert(qrMenuItemSizes).values(row);
        }),
        auditStatement({ userId: session.userId, action: "QR_ITEM_UPDATED", entityType: "qr_menu_item", entityId: id, oldValue: before, newValue: after }),
      ]);
      return done(`${v.name} saved.`);
    }
    const [{ top }] = await db
      .select({ top: max(qrMenuItems.displayOrder) })
      .from(qrMenuItems)
      .where(eq(qrMenuItems.categoryId, v.categoryId));
    const id = crypto.randomUUID();
    if (v.sizes.some((x) => x.id)) throw new UserError("Something went wrong with the sizes. Reload the page.");
    await atomic([
      db.insert(qrMenuItems).values({ id, ...values, displayOrder: (top ?? 0) + 1 }),
      ...(links.length ? [db.insert(qrMenuItemProducts).values(linkRows(id))] : []),
      ...(sectionIds.length ? [db.insert(qrMenuItemSections).values(sectionRows(id))] : []),
      ...(sizes.length ? [db.insert(qrMenuItemSizes).values(sizes.map((_, n) => sizeRow(id, n)))] : []),
      auditStatement({ userId: session.userId, action: "QR_ITEM_CREATED", entityType: "qr_menu_item", entityId: id, newValue: after }),
    ]);
    return done(`${v.name} added.`);
  });
}

const madeInSchema = z.object({
  changes: z
    .array(z.object({ itemId: uuidSchema, was: z.array(uuidSchema).max(30), sectionIds: z.array(uuidSchema).max(30) }))
    .min(1)
    .max(500),
});

/** Admin → QR menu → Made in: where several items are made, at once. `was` is what the person saw, so nobody else's change is overwritten. */
export async function saveQrMadeIn(input: z.input<typeof madeInSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_menu");
    const { changes } = parsed(madeInSchema, input);
    const ids = changes.map((c) => c.itemId);
    if (new Set(ids).size !== ids.length) throw new UserError("An item is listed twice. Reload the page.");
    const [items, makers, all, { noDeliveries }] = await Promise.all([
      db.select({ id: qrMenuItems.id, name: qrMenuItems.name }).from(qrMenuItems).where(inArray(qrMenuItems.id, ids)),
      db.select().from(qrMenuItemSections).where(inArray(qrMenuItemSections.menuItemId, ids)),
      db.select({ id: sections.id, name: sections.name }).from(sections),
      getQrSetting(),
    ]);
    const sectionName = new Map(all.map((s) => [s.id, s.name]));
    const names = (list: readonly string[]) => list.map((id) => sectionName.get(id));
    const events = changes.map((c) => {
      const item = items.find((i) => i.id === c.itemId);
      if (!item) throw new UserError("One of these items no longer exists. Reload the page.");
      const now = makers.filter((m) => m.menuItemId === c.itemId).map((m) => m.sectionId);
      if (!sameSections(now, [...new Set(c.was)])) throw new UserError(`Someone else changed where ${item.name} is made. Reload the page and try again.`);
      if (c.sectionIds.some((id) => !sectionName.has(id))) throw new UserError("A section you picked no longer exists. Reload the page.");
      if (c.sectionIds.length > 0 && c.sectionIds.every((id) => noDeliveries.includes(id)))
        throw new UserError(`${item.name}: pick a section that takes QR orders. This one is set to No deliveries in Settings.`);
      return {
        userId: session.userId,
        action: "QR_ITEM_MADE_IN" as const,
        entityType: "qr_menu_item" as const,
        entityId: item.id,
        oldValue: { name: item.name, sections: names(now) },
        newValue: { name: item.name, sections: names(c.sectionIds) },
      };
    });
    const rows = changes.flatMap((c) => [...new Set(c.sectionIds)].map((sectionId) => ({ menuItemId: c.itemId, sectionId })));
    await atomic([
      db.delete(qrMenuItemSections).where(inArray(qrMenuItemSections.menuItemId, ids)),
      ...(rows.length ? [db.insert(qrMenuItemSections).values(rows)] : []),
      auditStatement(events),
    ]);
    return done(`Saved where ${changes.length === 1 ? events[0]!.newValue.name : `${changes.length} items`} ${changes.length === 1 ? "is" : "are"} made.`);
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
      auditStatement({
        userId: session.userId,
        action: v.available ? "QR_ITEM_BACK_IN_STOCK" : "QR_ITEM_SOLD_OUT",
        entityType: "qr_menu_item",
        entityId: v.id,
        newValue: { name: cur.name },
      }),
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
      auditStatement({
        userId: session.userId,
        action: v.active ? "QR_ITEM_RESTORED" : "QR_ITEM_ARCHIVED",
        entityType: "qr_menu_item",
        entityId: v.id,
        newValue: { name: cur.name },
      }),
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
  /** Seats nobody can sit in, like "F12, G3-G5". */
  blocked: z.string().max(600, "Too long"),
  serveSectionId: uuidSchema.nullable(),
  /** Rows another section serves. */
  rowSections: z.array(z.object({ from: z.string().max(1), to: z.string().max(1), sectionId: z.string().max(40) })).max(26),
});
export type QrScreenInput = z.input<typeof screenSchema>;

export async function saveQrScreen(input: QrScreenInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_screens");
    const v = parsed(screenSchema, input);
    const seatRows = rule(() => parseSeatLayout(v.seats), "seats");
    const blockedSeats = rule(() => parseBlockedSeats(v.blocked, seatRows), "blocked");
    const rowSections = rule(() => checkRowSections(v.rowSections, seatRows), "rowSections");
    const serving = [v.serveSectionId, ...rowSections.map((r) => r.sectionId)];
    await sectionsExist(serving);
    const { noDeliveries } = await getQrSetting();
    if (serving.some((id) => id !== null && noDeliveries.includes(id)))
      throw new UserError("A section you picked is set to No deliveries in Settings. Pick another one.");
    const [clash] = await db
      .select({ id: qrScreens.id })
      .from(qrScreens)
      .where(and(sql`lower(${qrScreens.name}) = lower(${v.name})`, v.id ? ne(qrScreens.id, v.id) : undefined));
    if (clash) throw new UserError("A screen with this name already exists.", { name: "Name already in use" });
    const after = { name: v.name, seats: formatSeatLayout(seatRows), blocked: formatBlockedSeats(blockedSeats), serveSectionId: v.serveSectionId, rowSections };
    if (v.id) {
      const id = v.id;
      const [cur] = await db.select().from(qrScreens).where(eq(qrScreens.id, id));
      if (!cur) throw new UserError("This screen no longer exists. Reload the page.");
      const curRows = cleanSeatRows(cur.seatRows);
      const before = {
        name: cur.name,
        seats: formatSeatLayout(curRows),
        blocked: formatBlockedSeats(cleanBlockedSeats(cur.blockedSeats, curRows)),
        serveSectionId: cur.serveSectionId,
        rowSections: cleanRowSections(cur.rowSections),
      };
      if (JSON.stringify(before) === JSON.stringify(after)) throw new UserError("Nothing changed.");
      await atomic([
        db.update(qrScreens).set({ name: v.name, seatRows, blockedSeats, rowSections, serveSectionId: v.serveSectionId }).where(eq(qrScreens.id, id)),
        auditStatement({ userId: session.userId, action: "QR_SCREEN_UPDATED", entityType: "qr_screen", entityId: id, oldValue: before, newValue: after }),
      ]);
      return done(`${v.name} saved.`);
    }
    const [{ top }] = await db.select({ top: max(qrScreens.displayOrder) }).from(qrScreens);
    const id = crypto.randomUUID();
    await atomic([
      db
        .insert(qrScreens)
        .values({ id, name: v.name, token: newToken(), seatRows, blockedSeats, rowSections, serveSectionId: v.serveSectionId, displayOrder: (top ?? 0) + 1 }),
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
      auditStatement({
        userId: session.userId,
        action: v.active ? "QR_SCREEN_RESTORED" : "QR_SCREEN_ARCHIVED",
        entityType: "qr_screen",
        entityId: v.id,
        newValue: { name: cur.name },
      }),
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
    // A show already on a screen that was archived later can still be corrected.
    const [onScreen] = screen.isActive || !v.id ? [] : await db.select({ screenId: qrShows.screenId }).from(qrShows).where(eq(qrShows.id, v.id));
    if (!screen.isActive && onScreen?.screenId !== v.screenId)
      throw new UserError("That screen is archived. Restore it to add shows.", { screenId: "Archived" });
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
      auditStatement({
        userId: session.userId,
        action: "QR_SHOW_ADDED",
        entityType: "qr_show",
        entityId: id,
        newValue: { screenId: v.screenId, businessDate: v.businessDate, ...describeShow(values) },
      }),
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
      auditStatement({
        userId: session.userId,
        action: v.cancelled ? "QR_SHOW_CANCELLED" : "QR_SHOW_RESTORED",
        entityType: "qr_show",
        entityId: v.id,
        newValue: describeShow(cur),
      }),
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
    const used = await Promise.all(
      [REAL_TABLES, TEST_TABLES].map((t) => db.select({ id: t.qrOrders.id }).from(t.qrOrders).where(eq(t.qrOrders.showId, v.id)).limit(1)),
    );
    if (used.some((r) => r.length > 0))
      throw new UserError("Guests already ordered for this show, so it stays on record. Cancel it instead: it then takes no more orders.");
    await atomic([
      db.delete(qrShows).where(eq(qrShows.id, v.id)),
      auditStatement({
        userId: session.userId,
        action: "QR_SHOW_DELETED",
        entityType: "qr_show",
        entityId: v.id,
        oldValue: { screenId: cur.screenId, businessDate: cur.businessDate, ...describeShow(cur) },
      }),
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
    return done(
      `${copies.length} ${copies.length === 1 ? "show" : "shows"} copied${skipped ? `; ${skipped} ${skipped === 1 ? "screen was" : "screens were"} already set up and left as they are` : ""}.`,
    );
  });
}
