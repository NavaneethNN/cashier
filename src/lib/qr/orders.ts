import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { db, withTransaction } from "@/db";
import { qrCategories, qrMenuItems, qrRateLimits, qrScreens, qrShows, sections, users } from "@/db/schema";
import { UserError } from "@/lib/action";
import { auditTable } from "@/lib/audit";
import { dataTables } from "@/lib/data/mode";
import { getQrSetting } from "@/lib/data/qr-setting";
import { getBusinessDate } from "@/lib/dates";
import { QrInputError } from "./errors";
import { isOrderStatus, OPEN_STATUSES, type OrderStatus, type PaymentMethod } from "./order-status";
import { type CartLine, type MenuPrice, priceLines } from "./pricing";
import { cleanSeatRows, deliveryChoices, type Delivery, isOrderable, normalizeSeat, type QrWindows, type SeatRow } from "./seats";

/*
 * QR orders: what guests see and place (/q/…), and what the kitchen, the counter and the office
 * read. Orders are day-to-day data, so they go to test mode's tables while test mode is on.
 */

const asUser = (e: unknown): never => {
  if (e instanceof QrInputError) throw new UserError(e.message);
  throw e;
};

/* ---------------------------------------------------------------- */
/* What the guest sees                                               */
/* ---------------------------------------------------------------- */

export type GuestScreen = { id: string; name: string; seatRows: SeatRow[] };
export type GuestShow = { id: string; title: string; startsAt: Date; intervalAt: Date | null; endsAt: Date; deliveries: Delivery[] };
export type GuestMenuItem = { id: string; name: string; description: string | null; pricePaise: number; isVeg: boolean; isAvailable: boolean };
export type GuestMenu = { id: string; name: string; items: GuestMenuItem[] }[];

const TOKEN = /^[\w-]{10,40}$/;

export async function screenByToken(token: string): Promise<GuestScreen | null> {
  if (!TOKEN.test(token)) return null;
  const [row] = await db
    .select({ id: qrScreens.id, name: qrScreens.name, seatRows: qrScreens.seatRows })
    .from(qrScreens)
    .where(and(eq(qrScreens.token, token), eq(qrScreens.isActive, true)));
  return row ? { id: row.id, name: row.name, seatRows: cleanSeatRows(row.seatRows) } : null;
}

/** The screen's shows taking orders now, with the delivery choices each has right now. */
export async function orderableShows(screenId: string, windows: QrWindows, enabled: readonly Delivery[], now = new Date()): Promise<GuestShow[]> {
  const rows = await db
    .select({ id: qrShows.id, title: qrShows.title, startsAt: qrShows.startsAt, intervalAt: qrShows.intervalAt, endsAt: qrShows.endsAt, isCancelled: qrShows.isCancelled })
    .from(qrShows)
    .where(
      and(
        eq(qrShows.screenId, screenId),
        eq(qrShows.isCancelled, false),
        gt(qrShows.endsAt, now),
        lt(qrShows.startsAt, new Date(now.getTime() + windows.opensMin * 60_000)),
      ),
    )
    .orderBy(asc(qrShows.startsAt));
  return rows
    .filter((s) => isOrderable(s, now, windows))
    .map((s) => ({ id: s.id, title: s.title, startsAt: s.startsAt, intervalAt: s.intervalAt, endsAt: s.endsAt, deliveries: deliveryChoices(s, now, windows, enabled) }))
    .filter((s) => s.deliveries.length > 0);
}

/** The guest menu: active categories with their active items (sold-out ones shown greyed out). */
export async function guestMenu(): Promise<GuestMenu> {
  const rows = await db
    .select({
      categoryId: qrCategories.id,
      categoryName: qrCategories.name,
      id: qrMenuItems.id,
      name: qrMenuItems.name,
      description: qrMenuItems.description,
      pricePaise: qrMenuItems.pricePaise,
      isVeg: qrMenuItems.isVeg,
      isAvailable: qrMenuItems.isAvailable,
    })
    .from(qrMenuItems)
    .innerJoin(qrCategories, eq(qrCategories.id, qrMenuItems.categoryId))
    .where(and(eq(qrMenuItems.isActive, true), eq(qrCategories.isActive, true)))
    .orderBy(asc(qrCategories.displayOrder), asc(qrMenuItems.displayOrder), asc(qrMenuItems.name));
  const menu: GuestMenu = [];
  for (const r of rows) {
    let cat = menu.find((c) => c.id === r.categoryId);
    if (!cat) menu.push((cat = { id: r.categoryId, name: r.categoryName, items: [] }));
    cat.items.push({ id: r.id, name: r.name, description: r.description, pricePaise: r.pricePaise, isVeg: r.isVeg, isAvailable: r.isAvailable });
  }
  return menu;
}

/* ---------------------------------------------------------------- */
/* Placing an order (public)                                         */
/* ---------------------------------------------------------------- */

export type PlaceInput = {
  token: string;
  showId: string;
  delivery: Delivery;
  seat: string;
  guestName: string;
  guestPhone: string;
  notes: string;
  lines: CartLine[];
  idempotencyKey: string;
};

/** Per window: orders from one phone (IP) for one screen, and orders for one screen. */
const LIMITS = { perGuest: 6, perScreen: 150, windowMinutes: 15 };

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim().slice(0, 64);
}

/** Counts a hit in a fixed window; true while under the limit. */
async function underLimit(key: string, max: number, windowMinutes: number): Promise<boolean> {
  const expired = sql`${qrRateLimits.windowStart} < now() - make_interval(mins => ${windowMinutes})`;
  const [row] = await db
    .insert(qrRateLimits)
    .values({ key, hits: 1 })
    .onConflictDoUpdate({
      target: qrRateLimits.key,
      set: {
        hits: sql`case when ${expired} then 1 else ${qrRateLimits.hits} + 1 end`,
        windowStart: sql`case when ${expired} then now() else ${qrRateLimits.windowStart} end`,
      },
    })
    .returning({ hits: qrRateLimits.hits });
  return (row?.hits ?? 0) <= max;
}

const PHONE = /^[6-9]\d{9}$/;

/** Checks and saves a guest's order. A retry with the same checkout key returns the same order. */
export async function placeOrder(input: PlaceInput): Promise<{ id: string; guestKey: string; number: number }> {
  const setting = await getQrSetting();
  if (!setting.guestsCanOrder) throw new UserError("Ordering from your seat isn't open right now. Please visit the counter.");
  if (!/^[\w-]{8,64}$/.test(input.idempotencyKey)) throw new UserError("Something went wrong. Refresh the page and try again.");
  const t = await dataTables();

  const [existing] = await db
    .select({ id: t.qrOrders.id, guestKey: t.qrOrders.guestKey, number: t.qrOrders.number })
    .from(t.qrOrders)
    .where(eq(t.qrOrders.idempotencyKey, input.idempotencyKey));
  if (existing) return existing;

  const screen = await screenByToken(input.token);
  if (!screen) throw new UserError("This QR code isn't taking orders. Please ask the staff.");

  const guestName = input.guestName.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!guestName) throw new UserError("Enter your name so the staff can find you.");
  const phone = input.guestPhone.replace(/[\s-]/g, "").replace(/^\+?91/, "");
  if (phone && !PHONE.test(phone)) throw new UserError("Enter a 10-digit mobile number, or leave it empty.");

  const ip = await clientIp();
  const [guestOk, screenOk] = await Promise.all([
    underLimit(`guest:${screen.id}:${ip}`, LIMITS.perGuest, LIMITS.windowMinutes),
    underLimit(`screen:${screen.id}`, LIMITS.perScreen, LIMITS.windowMinutes),
  ]);
  if (!guestOk) throw new UserError("You've placed several orders just now. Please wait a few minutes, or visit the counter.");
  if (!screenOk) throw new UserError("The kitchen is very busy right now. Please order at the counter.");

  const shows = await orderableShows(screen.id, setting.windows, setting.deliveries);
  const show = shows.find((s) => s.id === input.showId);
  if (!show) throw new UserError("This show isn't taking orders any more. Reload the page to see what's open.");
  if (!show.deliveries.includes(input.delivery)) throw new UserError("That delivery time has closed. Pick another one.");
  let seat: string | null = null;
  if (input.delivery !== "collect") {
    seat = normalizeSeat(screen.seatRows, input.seat);
    if (!seat) throw new UserError("Enter your seat as printed on your ticket, like F12.");
  }

  const itemIds = input.lines.map((l) => l.itemId).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const menuRows = itemIds.length
    ? await db
        .select({ id: qrMenuItems.id, name: qrMenuItems.name, pricePaise: qrMenuItems.pricePaise, isAvailable: qrMenuItems.isAvailable, isActive: qrMenuItems.isActive, catActive: qrCategories.isActive, prepSectionId: qrMenuItems.prepSectionId })
        .from(qrMenuItems)
        .innerJoin(qrCategories, eq(qrCategories.id, qrMenuItems.categoryId))
        .where(inArray(qrMenuItems.id, itemIds))
    : [];
  const menu = new Map<string, MenuPrice>(
    menuRows.filter((m) => m.isActive && m.catActive).map((m) => [m.id, { name: m.name, pricePaise: m.pricePaise, isAvailable: m.isAvailable }]),
  );
  let priced: ReturnType<typeof priceLines>;
  try {
    priced = priceLines(input.lines, menu);
  } catch (e) {
    return asUser(e);
  }
  const prepOf = new Map(menuRows.map((m) => [m.id, m.prepSectionId]));
  const day = getBusinessDate();
  const guestKey = randomBytes(16).toString("base64url");
  const notes = input.notes.trim().slice(0, 200) || null;

  try {
    return await withTransaction(async (tx) => {
      const [counter] = await tx
        .insert(t.qrOrderCounters)
        .values({ businessDate: day, last: 1 })
        .onConflictDoUpdate({ target: t.qrOrderCounters.businessDate, set: { last: sql`${t.qrOrderCounters.last} + 1` } })
        .returning({ last: t.qrOrderCounters.last });
      const [order] = await tx
        .insert(t.qrOrders)
        .values({
          businessDate: day,
          number: counter!.last,
          showId: show.id,
          screenId: screen.id,
          delivery: input.delivery,
          seat,
          guestName,
          guestPhone: phone || null,
          notes,
          subtotalPaise: priced.subtotalPaise,
          idempotencyKey: input.idempotencyKey,
          guestKey,
        })
        .returning({ id: t.qrOrders.id, number: t.qrOrders.number, guestKey: t.qrOrders.guestKey });
      await tx.insert(t.qrOrderItems).values(
        priced.lines.map((l) => ({ orderId: order!.id, menuItemId: l.itemId, name: l.name, pricePaise: l.pricePaise, quantity: l.quantity, notes: l.notes, prepSectionId: prepOf.get(l.itemId) ?? null })),
      );
      await tx.insert(t.qrOrderEvents).values({ orderId: order!.id, fromStatus: null, toStatus: "placed" });
      await tx.insert(t.auditLogs).values({
        userId: null,
        action: "QR_ORDER_PLACED",
        entityType: "qr_order",
        entityId: order!.id,
        newValue: { number: order!.number, screen: screen.name, show: show.title, delivery: input.delivery, seat, subtotalPaise: priced.subtotalPaise, items: priced.lines.map((l) => `${l.quantity} x ${l.name}`) },
      });
      return order!;
    });
  } catch (error) {
    // Two taps raced: the second returns the first one's order.
    const [winner] = await db
      .select({ id: t.qrOrders.id, guestKey: t.qrOrders.guestKey, number: t.qrOrders.number })
      .from(t.qrOrders)
      .where(eq(t.qrOrders.idempotencyKey, input.idempotencyKey));
    if (winner) return winner;
    throw error;
  }
}

/* ---------------------------------------------------------------- */
/* Reading orders                                                    */
/* ---------------------------------------------------------------- */

export type OrderLine = { id: string; name: string; pricePaise: number; quantity: number; notes: string | null; prepSectionId: string | null };
export type OrderView = {
  id: string;
  number: number;
  businessDate: string;
  status: OrderStatus;
  delivery: Delivery;
  seat: string | null;
  screenName: string;
  serveSectionId: string | null;
  showTitle: string;
  showStartsAt: Date;
  intervalAt: Date | null;
  guestName: string;
  guestPhone: string | null;
  notes: string | null;
  subtotalPaise: number;
  paid: boolean;
  paymentMethod: PaymentMethod | null;
  paidByName: string | null;
  handedOverByName: string | null;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: OrderLine[];
};

async function loadOrders(where: (t: Awaited<ReturnType<typeof dataTables>>) => ReturnType<typeof and>, order: "asc" | "desc", limit: number): Promise<OrderView[]> {
  const t = await dataTables();
  const paidBy = sql<string | null>`(select ${users.fullName} from ${users} where ${users.id} = ${t.qrOrders.paidBy})`;
  const handedBy = sql<string | null>`(select ${users.fullName} from ${users} where ${users.id} = ${t.qrOrders.handedOverBy})`;
  const rows = await db
    .select({
      id: t.qrOrders.id,
      number: t.qrOrders.number,
      businessDate: t.qrOrders.businessDate,
      status: t.qrOrders.status,
      delivery: t.qrOrders.delivery,
      seat: t.qrOrders.seat,
      screenName: qrScreens.name,
      serveSectionId: qrScreens.serveSectionId,
      showTitle: qrShows.title,
      showStartsAt: qrShows.startsAt,
      intervalAt: qrShows.intervalAt,
      guestName: t.qrOrders.guestName,
      guestPhone: t.qrOrders.guestPhone,
      notes: t.qrOrders.notes,
      subtotalPaise: t.qrOrders.subtotalPaise,
      paidAt: t.qrOrders.paidAt,
      paymentMethod: t.qrOrders.paymentMethod,
      paidByName: paidBy,
      handedOverByName: handedBy,
      cancelReason: t.qrOrders.cancelReason,
      createdAt: t.qrOrders.createdAt,
      updatedAt: t.qrOrders.updatedAt,
    })
    .from(t.qrOrders)
    .innerJoin(qrScreens, eq(qrScreens.id, t.qrOrders.screenId))
    .innerJoin(qrShows, eq(qrShows.id, t.qrOrders.showId))
    .where(where(t))
    .orderBy(order === "asc" ? asc(t.qrOrders.createdAt) : desc(t.qrOrders.createdAt))
    .limit(limit);
  if (rows.length === 0) return [];
  const items = await db
    .select()
    .from(t.qrOrderItems)
    .where(inArray(t.qrOrderItems.orderId, rows.map((r) => r.id)));
  return rows.map((r) => ({
    ...r,
    status: isOrderStatus(r.status) ? r.status : "placed",
    delivery: r.delivery as Delivery,
    paid: r.paidAt !== null,
    paymentMethod: r.paymentMethod as PaymentMethod | null,
    items: items
      .filter((i) => i.orderId === r.id)
      .map((i) => ({ id: i.id, name: i.name, pricePaise: i.pricePaise, quantity: i.quantity, notes: i.notes, prepSectionId: i.prepSectionId })),
  }));
}

/** Orders still in progress, oldest first (the kitchen display and the counter list). */
export function getOpenOrders(): Promise<OrderView[]> {
  return loadOrders((t) => and(inArray(t.qrOrders.status, [...OPEN_STATUSES])), "asc", 200);
}

/** A business day's orders, newest first (the office's orders board). */
export function getDayOrders(businessDate: string): Promise<OrderView[]> {
  return loadOrders((t) => and(eq(t.qrOrders.businessDate, businessDate)), "desc", 500);
}

/** One order for the guest's tracker: only with the secret from their link. */
export async function getGuestOrder(id: string, key: string): Promise<OrderView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[\w-]{16,40}$/.test(key)) return null;
  const [order] = await loadOrders((t) => and(eq(t.qrOrders.id, id), eq(t.qrOrders.guestKey, key)), "asc", 1);
  return order ?? null;
}

export async function getOrder(id: string): Promise<OrderView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [order] = await loadOrders((t) => and(eq(t.qrOrders.id, id)), "asc", 1);
  return order ?? null;
}

/** Section names, for showing where items are prepared and screens served. */
export async function sectionNames(): Promise<Record<string, string>> {
  const rows = await db.select({ id: sections.id, name: sections.name }).from(sections);
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}

/* ---------------------------------------------------------------- */
/* Changing orders (staff)                                           */
/* ---------------------------------------------------------------- */

type Change = {
  status?: OrderStatus;
  paid?: { method: PaymentMethod };
  handedOver?: boolean;
  cancelReason?: string;
};

/**
 * Applies a checked change to an order that is still in the state the caller saw (`from`), with
 * its event and audit rows, in one transaction. Fails when someone else changed it first.
 */
export async function changeOrder(orderId: string, from: { status: OrderStatus; paid: boolean }, change: Change, userId: string, action: string, note?: string) {
  const t = await dataTables();
  const log = await auditTable();
  const now = new Date();
  const set: Record<string, unknown> = { updatedAt: now };
  if (change.status) set.status = change.status;
  if (change.paid) Object.assign(set, { paidAt: now, paidBy: userId, paymentMethod: change.paid.method });
  if (change.handedOver) Object.assign(set, { handedOverAt: now, handedOverBy: userId });
  if (change.cancelReason) Object.assign(set, { cancelledAt: now, cancelledBy: userId, cancelReason: change.cancelReason });
  await withTransaction(async (tx) => {
    const [row] = await tx
      .update(t.qrOrders)
      .set(set)
      .where(
        and(
          eq(t.qrOrders.id, orderId),
          eq(t.qrOrders.status, from.status),
          from.paid ? sql`${t.qrOrders.paidAt} is not null` : sql`${t.qrOrders.paidAt} is null`,
        ),
      )
      .returning({ number: t.qrOrders.number });
    if (!row) throw new UserError("Someone else just updated this order. The page now shows it as it is.");
    if (change.status) await tx.insert(t.qrOrderEvents).values({ orderId, fromStatus: from.status, toStatus: change.status, userId, note: note ?? null });
    await tx.insert(log).values({
      userId,
      action,
      entityType: "qr_order",
      entityId: orderId,
      oldValue: { status: from.status, paid: from.paid },
      newValue: { number: row.number, ...(change.status && { status: change.status }), ...(change.paid && { paid: change.paid.method }), ...(note && { note }) },
    });
  });
}

