import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { after } from "next/server";
import { db, withTransaction } from "@kg/db";
import { type DataTables, qrCategories, qrMenuItems, qrRateLimits, qrScreens, qrShows, sections, users } from "@kg/db/schema";
import { UserError } from "@kg/core/action";
import { auditTable } from "@kg/core/audit";
import { dataTables } from "@kg/core/test-mode";
import { getQrSetting } from "./qr-setting";
import { getBusinessDate } from "@kg/core/dates";
import { notifyStaff } from "./alerts";
import { QrInputError } from "./errors";
import { isOrderStatus, OPEN_STATUSES, type OrderStatus, type PaidVia, type PaymentMethod } from "./order-status";
import { loadPaymentKeys } from "./payment-keys";
import { type CartLine, type MenuPrice, type PricedLine, priceLines } from "./pricing";
import { createRazorpayOrder, refundRazorpayPayment, verifyPaymentSignature, verifyWebhookSignature } from "./razorpay";
import { cleanSeatRows, deliveryChoices, type Delivery, isOrderable, normalizeSeat, type QrWindows, type SeatRow } from "./seats";
import type { QrSetting } from "./settings";

/*
 * QR orders: what guests see and place (/q/…), what the kitchen, the counter and the office read,
 * and online payments. Orders are day-to-day data, so they go to test mode's tables while test mode
 * is on.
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

/** Quantities of each menu item ordered by QR on a business day (cancelled orders don't count). */
export async function soldToday(t: DataTables, businessDate: string, itemIds?: string[]): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: t.qrOrderItems.menuItemId, qty: sql<number>`sum(${t.qrOrderItems.quantity})::int` })
    .from(t.qrOrderItems)
    .innerJoin(t.qrOrders, eq(t.qrOrders.id, t.qrOrderItems.orderId))
    .where(and(eq(t.qrOrders.businessDate, businessDate), ne(t.qrOrders.status, "cancelled"), itemIds?.length ? inArray(t.qrOrderItems.menuItemId, itemIds) : undefined))
    .groupBy(t.qrOrderItems.menuItemId);
  return new Map(rows.map((r) => [r.id, r.qty]));
}

/** The guest menu: active categories with their active items (sold-out ones, and ones at their daily limit, shown greyed out). */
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
      dailyLimit: qrMenuItems.dailyLimit,
    })
    .from(qrMenuItems)
    .innerJoin(qrCategories, eq(qrCategories.id, qrMenuItems.categoryId))
    .where(and(eq(qrMenuItems.isActive, true), eq(qrCategories.isActive, true)))
    .orderBy(asc(qrCategories.displayOrder), asc(qrMenuItems.displayOrder), asc(qrMenuItems.name));
  const limited = rows.filter((r) => r.dailyLimit !== null).map((r) => r.id);
  const sold = limited.length ? await soldToday(await dataTables(), getBusinessDate(), limited) : new Map<string, number>();
  const menu: GuestMenu = [];
  for (const r of rows) {
    let cat = menu.find((c) => c.id === r.categoryId);
    if (!cat) menu.push((cat = { id: r.categoryId, name: r.categoryName, items: [] }));
    const left = r.dailyLimit === null ? Infinity : r.dailyLimit - (sold.get(r.id) ?? 0);
    cat.items.push({ id: r.id, name: r.name, description: r.description, pricePaise: r.pricePaise, isVeg: r.isVeg, isAvailable: r.isAvailable && left > 0 });
  }
  return menu;
}

/** What guests can pay with right now. */
export async function guestPaymentChoices(setting: QrSetting): Promise<{ counter: boolean; online: { keyId: string } | null }> {
  const keys = setting.onlinePayments ? await loadPaymentKeys() : null;
  return { counter: setting.counterPayments, online: keys ? { keyId: keys.keyId } : null };
}

/* ---------------------------------------------------------------- */
/* Checking and placing an order (public)                            */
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

/** Now and then (about one checkout in 50), clears rate-limit rows whose window ended long ago, so the table stays small. */
function tidyRateLimits() {
  if (Math.random() < 0.02) after(() => db.delete(qrRateLimits).where(lt(qrRateLimits.windowStart, sql`now() - interval '1 hour'`)).then(() => undefined));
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

/** A checked, priced checkout: everything needed to save the order (also kept with an online payment). */
type Checked = {
  screenId: string;
  screenName: string;
  showId: string;
  showTitle: string;
  delivery: Delivery;
  seat: string | null;
  guestName: string;
  guestPhone: string | null;
  notes: string | null;
  lines: (PricedLine & { prepSectionId: string | null })[];
  subtotalPaise: number;
};

/** Checks a guest's checkout against the screen, the show, the menu and the limits. */
async function checkCheckout(input: PlaceInput, setting: QrSetting, t: DataTables): Promise<Checked> {
  if (!setting.guestsCanOrder) throw new UserError("Ordering from your seat isn't open right now. Please visit the counter.");
  if (!/^[\w-]{8,64}$/.test(input.idempotencyKey)) throw new UserError("Something went wrong. Refresh the page and try again.");
  const screen = await screenByToken(input.token);
  if (!screen) throw new UserError("This QR code isn't taking orders. Please ask the staff.");

  const guestName = input.guestName.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!guestName) throw new UserError("Enter your name so the staff can find you.");
  const phone = input.guestPhone.replace(/[\s-]/g, "").replace(/^\+?91/, "");
  if (phone && !PHONE.test(phone)) throw new UserError("Enter a 10-digit mobile number, or leave it empty.");

  const ip = await clientIp();
  tidyRateLimits();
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
        .select({
          id: qrMenuItems.id,
          name: qrMenuItems.name,
          pricePaise: qrMenuItems.pricePaise,
          isAvailable: qrMenuItems.isAvailable,
          isActive: qrMenuItems.isActive,
          catActive: qrCategories.isActive,
          prepSectionId: qrMenuItems.prepSectionId,
          dailyLimit: qrMenuItems.dailyLimit,
        })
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
  const limited = menuRows.filter((m) => m.dailyLimit !== null);
  if (limited.length) {
    const sold = await soldToday(t, getBusinessDate(), limited.map((m) => m.id));
    for (const m of limited) {
      const want = priced.lines.find((l) => l.itemId === m.id)?.quantity ?? 0;
      const left = m.dailyLimit! - (sold.get(m.id) ?? 0);
      if (want > left) throw new UserError(left > 0 ? `Only ${left} ${m.name} left today. Change the quantity to continue.` : `${m.name} just sold out. Remove it to continue.`);
    }
  }
  const prepOf = new Map(menuRows.map((m) => [m.id, m.prepSectionId]));
  return {
    screenId: screen.id,
    screenName: screen.name,
    showId: show.id,
    showTitle: show.title,
    delivery: input.delivery,
    seat,
    guestName,
    guestPhone: phone || null,
    notes: input.notes.trim().slice(0, 200) || null,
    lines: priced.lines.map((l) => ({ ...l, prepSectionId: prepOf.get(l.itemId) ?? null })),
    subtotalPaise: priced.subtotalPaise,
  };
}

type Placed = { id: string; guestKey: string; number: number };

async function byKey(t: DataTables, idempotencyKey: string): Promise<Placed | undefined> {
  const [row] = await db.select({ id: t.qrOrders.id, guestKey: t.qrOrders.guestKey, number: t.qrOrders.number }).from(t.qrOrders).where(eq(t.qrOrders.idempotencyKey, idempotencyKey));
  return row;
}

/** Saves a checked order (numbered per business day), its lines, history and audit row, in one transaction. */
async function insertOrder(t: DataTables, setting: QrSetting, c: Checked, idempotencyKey: string, paidOnline?: { paymentRowId: string }): Promise<Placed> {
  const existing = await byKey(t, idempotencyKey);
  if (existing) return existing;
  const day = getBusinessDate();
  const guestKey = randomBytes(16).toString("base64url");
  try {
    const placed = await withTransaction(async (tx) => {
      const [counter] = await tx
        .insert(t.qrOrderCounters)
        .values({ businessDate: day, last: 1 })
        .onConflictDoUpdate({ target: t.qrOrderCounters.businessDate, set: { last: sql`${t.qrOrderCounters.last} + 1` } })
        .returning({ last: t.qrOrderCounters.last });
      const paid = paidOnline ? { paidAt: new Date(), paymentMethod: "online" } : {};
      const [order] = await tx
        .insert(t.qrOrders)
        .values({
          businessDate: day,
          number: counter!.last,
          showId: c.showId,
          screenId: c.screenId,
          delivery: c.delivery,
          seat: c.seat,
          guestName: c.guestName,
          guestPhone: c.guestPhone,
          notes: c.notes,
          subtotalPaise: c.subtotalPaise,
          idempotencyKey,
          guestKey,
          ...paid,
        })
        .returning({ id: t.qrOrders.id, number: t.qrOrders.number, guestKey: t.qrOrders.guestKey });
      await tx.insert(t.qrOrderItems).values(
        c.lines.map((l) => ({ orderId: order!.id, menuItemId: l.itemId, name: l.name, pricePaise: l.pricePaise, quantity: l.quantity, notes: l.notes, prepSectionId: l.prepSectionId })),
      );
      await tx.insert(t.qrOrderEvents).values({ orderId: order!.id, fromStatus: null, toStatus: "placed", note: paidOnline ? "Paid online" : null });
      if (paidOnline) await tx.update(t.qrOnlinePayments).set({ orderId: order!.id }).where(eq(t.qrOnlinePayments.id, paidOnline.paymentRowId));
      await tx.insert(t.auditLogs).values({
        userId: null,
        action: paidOnline ? "QR_ORDER_PAID_ONLINE" : "QR_ORDER_PLACED",
        entityType: "qr_order",
        entityId: order!.id,
        newValue: {
          number: order!.number,
          screen: c.screenName,
          show: c.showTitle,
          delivery: c.delivery,
          seat: c.seat,
          subtotalPaise: c.subtotalPaise,
          items: c.lines.map((l) => `${l.quantity} x ${l.name}`),
          ...(paidOnline && { paid: "online" }),
        },
      });
      return order!;
    });
    after(() => notifyStaff("new", { number: placed.number, where: c.screenName, items: c.lines.map((l) => `${l.quantity}× ${l.name}`).join(", ") }));
    return placed;
  } catch (error) {
    // Two taps raced: the second returns the first one's order.
    const winner = await byKey(t, idempotencyKey);
    if (winner) return winner;
    throw error;
  }
}

/** A guest's order paid at the counter (or on delivery). A retry with the same checkout key returns the same order. */
export async function placeOrder(input: PlaceInput): Promise<Placed> {
  const [setting, t] = await Promise.all([getQrSetting(), dataTables()]);
  const existing = await byKey(t, input.idempotencyKey);
  if (existing) return existing;
  if (!setting.counterPayments) throw new UserError("Please pay online to place your order.");
  const checked = await checkCheckout(input, setting, t);
  return insertOrder(t, setting, checked, input.idempotencyKey);
}

/* ---------------------------------------------------------------- */
/* Online payments (Razorpay)                                        */
/* ---------------------------------------------------------------- */

export type OnlineCheckout = { kind: "order"; order: Placed } | { kind: "pay"; keyId: string; razorpayOrderId: string; amountPaise: number };

/**
 * Checks the checkout and opens a Razorpay payment for it. The order is created only once the
 * payment is confirmed. Idempotent per checkout key: a retry gets the same Razorpay order.
 */
export async function startOnlineCheckout(input: PlaceInput): Promise<OnlineCheckout> {
  const [setting, t] = await Promise.all([getQrSetting(), dataTables()]);
  const keys = setting.onlinePayments ? await loadPaymentKeys() : null;
  if (!keys) throw new UserError("Online payment isn't available right now. Please pay at the counter.");
  let [payment] = await db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.idempotencyKey, input.idempotencyKey));
  if (payment?.status === "paid" || payment?.status === "refunded") {
    const order = payment.orderId ? await byKey(t, `pay-${payment.id}`) : undefined;
    if (order) return { kind: "order", order };
  }
  if (!payment) {
    const checked = await checkCheckout(input, setting, t);
    const id = crypto.randomUUID();
    try {
      [payment] = await db.insert(t.qrOnlinePayments).values({ id, idempotencyKey: input.idempotencyKey, amountPaise: checked.subtotalPaise, request: checked }).returning();
    } catch {
      [payment] = await db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.idempotencyKey, input.idempotencyKey));
    }
  }
  if (!payment) throw new Error("Online payment row missing.");
  if (!payment.razorpayOrderId) {
    let rzp: { id: string };
    try {
      rzp = await createRazorpayOrder(keys, payment.amountPaise, payment.id);
    } catch (e) {
      if (e instanceof QrInputError) throw new UserError("Online payment isn't working right now. Please pay at the counter.");
      throw e;
    }
    const [updated] = await db
      .update(t.qrOnlinePayments)
      .set({ razorpayOrderId: rzp.id })
      .where(and(eq(t.qrOnlinePayments.id, payment.id), isNull(t.qrOnlinePayments.razorpayOrderId)))
      .returning();
    // Two taps raced: keep whichever Razorpay order was saved first.
    payment = updated ?? (await db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.id, payment.id)))[0]!;
  }
  return { kind: "pay", keyId: keys.keyId, razorpayOrderId: payment.razorpayOrderId!, amountPaise: payment.amountPaise };
}

/**
 * Marks the payment paid and creates its order. Safe to run twice (browser callback and webhook).
 * Money is taken, so the order goes through even if the show closed or an item sold out since.
 */
async function fulfil(t: DataTables, paymentId: string, razorpayPaymentId: string): Promise<Placed> {
  await db
    .update(t.qrOnlinePayments)
    .set({ status: "paid", razorpayPaymentId, paidAt: new Date() })
    .where(and(eq(t.qrOnlinePayments.id, paymentId), eq(t.qrOnlinePayments.status, "created")));
  const [payment] = await db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.id, paymentId));
  if (!payment) throw new Error(`Online payment ${paymentId} missing.`);
  return insertOrder(t, await getQrSetting(), payment.request as Checked, `pay-${payment.id}`, { paymentRowId: payment.id });
}

/** The browser's signed callback after Checkout succeeds. */
export async function confirmOnlinePayment(input: { razorpayOrderId: string; razorpayPaymentId: string; signature: string }): Promise<Placed> {
  const [t, keys] = await Promise.all([dataTables(), loadPaymentKeys()]);
  const [payment] = keys ? await db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.razorpayOrderId, input.razorpayOrderId)) : [];
  if (!keys || !payment || !verifyPaymentSignature(keys.keySecret, payment.razorpayOrderId!, input.razorpayPaymentId, input.signature)) {
    throw new UserError("We couldn't confirm the payment. If money left your account, show this screen at the counter.");
  }
  return fulfil(t, payment.id, input.razorpayPaymentId);
}

/**
 * Razorpay's webhook (payment.captured / order.paid): creates the order if the guest's browser
 * never came back. Looks in both the real and the test tables, as test mode may have changed since.
 * Returns false for events it doesn't act on; throws on a bad signature.
 */
export async function handleRazorpayWebhook(rawBody: string, signature: string, tables: DataTables[]): Promise<boolean> {
  const keys = await loadPaymentKeys();
  if (!keys || !verifyWebhookSignature(keys.webhookSecret, rawBody, signature)) throw new UserError("Bad signature.");
  const event = JSON.parse(rawBody) as { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; amount?: number } } } };
  if (event.event !== "payment.captured" && event.event !== "order.paid") return false;
  const entity = event.payload?.payment?.entity;
  if (!entity?.id || !entity.order_id) return false;
  for (const t of tables) {
    const [payment] = await db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.razorpayOrderId, entity.order_id));
    if (!payment) continue;
    if (entity.amount !== payment.amountPaise) throw new Error(`QR payment ${payment.id}: paid ${entity.amount}, expected ${payment.amountPaise}.`);
    await fulfil(t, payment.id, entity.id);
    return true;
  }
  return false;
}

export type OnlinePaymentView = {
  id: string;
  createdAt: Date;
  amountPaise: number;
  status: "created" | "paid" | "refunded";
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  orderNumber: number | null;
  businessDate: string | null;
  refundedPaise: number | null;
  refundId: string | null;
};

/** Online payments started on a business day (by their order's date, or when they were started). */
export async function getOnlinePayments(businessDate: string): Promise<OnlinePaymentView[]> {
  const t = await dataTables();
  const rows = await db
    .select({
      id: t.qrOnlinePayments.id,
      createdAt: t.qrOnlinePayments.createdAt,
      amountPaise: t.qrOnlinePayments.amountPaise,
      status: t.qrOnlinePayments.status,
      razorpayOrderId: t.qrOnlinePayments.razorpayOrderId,
      razorpayPaymentId: t.qrOnlinePayments.razorpayPaymentId,
      orderNumber: t.qrOrders.number,
      businessDate: t.qrOrders.businessDate,
      refundedPaise: t.qrOnlinePayments.refundedPaise,
      refundId: t.qrOnlinePayments.refundId,
    })
    .from(t.qrOnlinePayments)
    .leftJoin(t.qrOrders, eq(t.qrOrders.id, t.qrOnlinePayments.orderId))
    .where(sql`coalesce(${t.qrOrders.businessDate}, (${t.qrOnlinePayments.createdAt} at time zone 'Asia/Kolkata' - interval '6 hours')::date) = ${businessDate}`)
    .orderBy(desc(t.qrOnlinePayments.createdAt))
    .limit(500);
  return rows.map((r) => ({ ...r, status: r.status as OnlinePaymentView["status"] }));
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
  paymentMethod: PaidVia | null;
  paidAt: Date | null;
  paidByName: string | null;
  refundedPaise: number | null;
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
  // Only online orders can have a refund, so the others skip the lookup.
  const refunded = sql<number | null>`case when ${t.qrOrders.paymentMethod} = 'online' then (select ${t.qrOnlinePayments.refundedPaise} from ${t.qrOnlinePayments} where ${t.qrOnlinePayments.orderId} = ${t.qrOrders.id} limit 1) end`.mapWith(Number);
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
      refundedPaise: refunded,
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
    paymentMethod: r.paymentMethod as PaidVia | null,
    refundedPaise: r.refundedPaise || null,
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

/**
 * A short stamp of the QR orders as the staff screens show them: it changes whenever an order is
 * placed or changed. The screens ask for it every few seconds and reload only when it changes
 * (one index read, instead of rebuilding the page).
 */
export async function qrBoardVersion(): Promise<string> {
  const t = await dataTables();
  const [row] = await db
    .select({ at: sql<string | null>`max(${t.qrOrders.updatedAt})::text`, open: sql<number>`count(*) filter (where ${inArray(t.qrOrders.status, [...OPEN_STATUSES])})::int` })
    .from(t.qrOrders)
    .where(gt(t.qrOrders.updatedAt, sql`now() - interval '2 days'`));
  return `${row?.at ?? "-"}|${row?.open ?? 0}`;
}

/** The guest tracker's stamp: when their order last changed (null without the right secret). */
export async function qrGuestVersion(id: string, key: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[\w-]{16,40}$/.test(key)) return null;
  const t = await dataTables();
  const [row] = await db
    .select({ at: sql<string>`${t.qrOrders.updatedAt}::text` })
    .from(t.qrOrders)
    .where(and(eq(t.qrOrders.id, id), eq(t.qrOrders.guestKey, key)));
  return row?.at ?? null;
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
  const [t, log] = await Promise.all([dataTables(), auditTable()]);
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
    return row;
  }).then((row) => {
    if (change.status === "ready") after(() => notifyStaff("ready", { number: row.number, where: "", items: "" }));
  });
}

/**
 * Refunds an online-paid order in full through Razorpay, before it is cancelled. Records the
 * refund on the payment, so a second cancel attempt never refunds twice.
 */
export async function refundOnlinePayment(orderId: string, userId: string, reason: string): Promise<number | null> {
  const t = await dataTables();
  const [payment] = await db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.orderId, orderId));
  if (!payment || payment.status === "refunded") return null;
  if (payment.status !== "paid" || !payment.razorpayPaymentId) throw new UserError("This online payment isn't confirmed yet. Try again in a minute.");
  const keys = await loadPaymentKeys();
  if (!keys) throw new UserError("Razorpay isn't set up any more, so the refund can't be made here. A super admin can set it up again in Payments.");
  let refund: { id: string; amount: number };
  try {
    refund = await refundRazorpayPayment(keys, payment.razorpayPaymentId, payment.amountPaise, reason);
  } catch (e) {
    if (e instanceof QrInputError) throw new UserError(`The refund didn't go through. ${e.message}`);
    throw e;
  }
  await db
    .update(t.qrOnlinePayments)
    .set({ status: "refunded", refundId: refund.id, refundedPaise: refund.amount, refundedAt: new Date(), refundedBy: userId })
    .where(eq(t.qrOnlinePayments.id, payment.id));
  await db.insert(await auditTable()).values({
    userId,
    action: "QR_ORDER_REFUNDED",
    entityType: "qr_order",
    entityId: orderId,
    newValue: { refundId: refund.id, amountPaise: refund.amount, reason },
  });
  return refund.amount;
}

