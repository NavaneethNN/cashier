import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@kg/db";
import { products, qrCategories, qrMenuItemProducts, qrMenuItems, qrMenuItemSections, qrMenuItemSizes, qrScreens, qrShows } from "@kg/db/schema";
import { cleanRowSections, type RowSection } from "@kg/qr/routing";
import { cleanBlockedSeats, cleanSeatRows, type SeatRow } from "@kg/qr/seats";
import { toNumber } from "@kg/core/quantity";

/* QR ordering setup reads (Admin → QR menu, Admin → Screens, and the guest page). */

export type QrCategory = { id: string; name: string; displayOrder: number; isActive: boolean };
export type QrItemProduct = { productId: string; productName: string; unit: string; quantity: number };
export type QrItemSize = { id: string; name: string; pricePaise: number; stockFactor: number };
export type QrMenuItem = {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  pricePaise: number;
  isVeg: boolean;
  isAvailable: boolean;
  isActive: boolean;
  displayOrder: number;
  photoId: string | null;
  /** The sections that make it (none: every section). */
  sectionIds: string[];
  sizes: QrItemSize[];
  dailyLimit: number | null;
  products: QrItemProduct[];
};

export async function getQrCategories(): Promise<QrCategory[]> {
  return db
    .select({ id: qrCategories.id, name: qrCategories.name, displayOrder: qrCategories.displayOrder, isActive: qrCategories.isActive })
    .from(qrCategories)
    .orderBy(asc(qrCategories.displayOrder), asc(qrCategories.name));
}

/** Every menu item (archived too) with the stock products it uses, in category then display order. */
export async function getQrMenuItems(): Promise<QrMenuItem[]> {
  const [items, links, makers, sizes] = await Promise.all([
    db.select().from(qrMenuItems).orderBy(asc(qrMenuItems.displayOrder), asc(qrMenuItems.name)),
    db
      .select({
        menuItemId: qrMenuItemProducts.menuItemId,
        productId: qrMenuItemProducts.productId,
        quantity: qrMenuItemProducts.quantity,
        productName: products.productName,
        unit: products.unit,
      })
      .from(qrMenuItemProducts)
      .innerJoin(products, eq(products.id, qrMenuItemProducts.productId))
      .orderBy(asc(products.productName)),
    db.select().from(qrMenuItemSections),
    db.select().from(qrMenuItemSizes).where(eq(qrMenuItemSizes.isActive, true)).orderBy(asc(qrMenuItemSizes.displayOrder)),
  ]);
  return items.map((i) => ({
    id: i.id,
    categoryId: i.categoryId,
    name: i.name,
    description: i.description,
    pricePaise: i.pricePaise,
    isVeg: i.isVeg,
    isAvailable: i.isAvailable,
    isActive: i.isActive,
    displayOrder: i.displayOrder,
    photoId: i.photoId,
    sectionIds: makers.filter((m) => m.menuItemId === i.id).map((m) => m.sectionId),
    sizes: sizes
      .filter((z) => z.menuItemId === i.id)
      .map((z) => ({ id: z.id, name: z.name, pricePaise: z.pricePaise, stockFactor: toNumber(z.stockFactor) ?? 1 })),
    dailyLimit: i.dailyLimit,
    products: links
      .filter((l) => l.menuItemId === i.id)
      .map((l) => ({ productId: l.productId, productName: l.productName, unit: l.unit, quantity: toNumber(l.quantity) ?? 0 })),
  }));
}

/** Active stock products to link menu items to. */
export async function getLinkableProducts(): Promise<{ id: string; name: string; unit: string }[]> {
  return db
    .select({ id: products.id, name: products.productName, unit: products.unit })
    .from(products)
    .where(eq(products.isActive, true))
    .orderBy(asc(products.productName));
}

export type QrScreen = {
  id: string;
  name: string;
  token: string;
  seatRows: SeatRow[];
  blockedSeats: string[];
  /** The section serving every row not in `rowSections`, and the counter for collecting. */
  serveSectionId: string | null;
  rowSections: RowSection[];
  displayOrder: number;
  isActive: boolean;
};

const toScreen = (r: typeof qrScreens.$inferSelect): QrScreen => ({
  id: r.id,
  name: r.name,
  token: r.token,
  seatRows: cleanSeatRows(r.seatRows),
  blockedSeats: cleanBlockedSeats(r.blockedSeats, cleanSeatRows(r.seatRows)),
  serveSectionId: r.serveSectionId,
  rowSections: cleanRowSections(r.rowSections),
  displayOrder: r.displayOrder,
  isActive: r.isActive,
});

export async function getQrScreens(): Promise<QrScreen[]> {
  const rows = await db.select().from(qrScreens).orderBy(asc(qrScreens.displayOrder), asc(qrScreens.name));
  return rows.map(toScreen);
}

export async function getQrScreen(id: string): Promise<QrScreen | null> {
  const [row] = await db.select().from(qrScreens).where(eq(qrScreens.id, id));
  return row ? toScreen(row) : null;
}

export type QrShow = {
  id: string;
  screenId: string;
  businessDate: string;
  title: string;
  startsAt: Date;
  intervalAt: Date | null;
  endsAt: Date;
  isCancelled: boolean;
};

const showColumns = {
  id: qrShows.id,
  screenId: qrShows.screenId,
  businessDate: qrShows.businessDate,
  title: qrShows.title,
  startsAt: qrShows.startsAt,
  intervalAt: qrShows.intervalAt,
  endsAt: qrShows.endsAt,
  isCancelled: qrShows.isCancelled,
};

/** The shows of business dates (all screens), by screen then start time. */
export async function getQrShows(businessDates: string[], screenId?: string): Promise<QrShow[]> {
  if (businessDates.length === 0) return [];
  return db
    .select(showColumns)
    .from(qrShows)
    .where(and(inArray(qrShows.businessDate, businessDates), screenId ? eq(qrShows.screenId, screenId) : undefined))
    .orderBy(asc(qrShows.startsAt));
}
