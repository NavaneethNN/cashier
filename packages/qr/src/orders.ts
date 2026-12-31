import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or, type SQL, sql } from "drizzle-orm";
import { after } from "next/server";
import { atomic, db, type Tx, withTransaction } from "@kg/db";
import {
  type DataTables,
  appSettings,
  products,
  qrCategories,
  qrMenuItemProducts,
  qrMenuItems,
  qrMenuItemSections,
  qrMenuItemSizes,
  qrPaymentSettings,
  qrScreens,
  qrShows,
  sections,
  users,
} from "@kg/db/schema";
import { UserError } from "@kg/core/action";
import { type AuditAction, auditTable } from "@kg/core/audit";
import { dataTables } from "@kg/core/test-mode";
import { getQrSetting } from "./qr-setting";
import { getBusinessDate } from "@kg/core/dates";
import { notifyStaff } from "./alerts";
import { batchOf } from "./batches";
import { recentRuns, runsStamp } from "./batch-store";
import { QrInputError } from "./errors";
import { HISTORY_HOURS, HISTORY_MAX } from "./guest-history";
import { isOrderStatus, OPEN_STATUSES, type OrderStatus, type PaidVia } from "./order-status";
import { loadPaymentKeys } from "./payment-keys";
import { cleanPhone } from "./phone";
import { itemLabel, type CartLine, type MenuPrice, type PricedLine, priceLines } from "./pricing";
import { clientIp, tidyRateLimits, underLimit } from "./rate-limit";
import { alertRefundDue, refundRow } from "./refunds";
import {
  cleanRowSections,
  combinedStatus,
  isWorkflow,
  routeItem,
  type RowSection,
  servingSection,
  splitParts,
  type Workflow,
  handlerOf,
  requestedParts,
  unfinishedParts,
} from "./routing";
import {
  cleanBlockedSeats,
  cleanSeatRows,
  deliveriesNow,
  deliveryChoices,
  type Delivery,
  isOrderable,
  normalizeSeat,
  type QrWindows,
  type SeatRow,
  screenOrderLimit,
} from "./seats";
import { deliverySections } from "./section-people";
import { cancelRefund, discountFor } from "./spend-target";
import { targetScope, usableTarget } from "./spend-target-store";
import { QR_SETTING_KEY, type QrSetting } from "./settings";
import { BOTH_TABLES } from "./test-pass";

/*
 * QR orders: what guests see and place (/q/…), what sections and the office read, and how orders
 * change. An order is made only once its online payment is confirmed (./online-payments.ts). Orders
 * are day-to-day data: test mode's go to its own tables (./test-pass.ts for guests).
 */

const asUser = (e: unknown): never => {
  if (e instanceof QrInputError) throw new UserError(e.message);
  throw e;
};

/* ---------------------------------------------------------------- */
/* What the guest sees                                               */
/* ---------------------------------------------------------------- */

export type GuestScreen = { id: string; name: string; seatRows: SeatRow[]; blockedSeats: string[]; rowSections: RowSection[]; serveSectionId: string | null };
export type GuestShow = { id: string; title: string; startsAt: Date; intervalAt: Date | null; endsAt: Date; deliveries: Delivery[] };
export type GuestSize = { id: string; name: string; pricePaise: number };
/** With sizes, `pricePaise` is the lowest of their prices. */
export type GuestMenuItem = {
  id: string;
  name: string;
  description: string | null;
  pricePaise: number;
  isVeg: boolean;
  isAvailable: boolean;
  photoId: string | null;
  sizes: GuestSize[];
};
export type GuestMenu = { id: string; name: string; items: GuestMenuItem[] }[];

const TOKEN = /^[\w-]{10,40}$/;

export async function screenByToken(token: string): Promise<GuestScreen | null> {
  if (!TOKEN.test(token)) return null;
  const [row] = await db
    .select({
      id: qrScreens.id,
      name: qrScreens.name,
      seatRows: qrScreens.seatRows,
      blockedSeats: qrScreens.blockedSeats,
      rowSections: qrScreens.rowSections,
      serveSectionId: qrScreens.serveSectionId,
    })
    .from(qrScreens)
    .where(and(eq(qrScreens.token, token), eq(qrScreens.isActive, true)));
  if (!row) return null;
  const seatRows = cleanSeatRows(row.seatRows);
  return { ...row, seatRows, blockedSeats: cleanBlockedSeats(row.blockedSeats, seatRows), rowSections: cleanRowSections(row.rowSections) };
}

/** The screen's shows taking orders now, with the delivery choices each has right now. */
export async function orderableShows(screenId: string, windows: QrWindows, enabled: readonly Delivery[], now = new Date()): Promise<GuestShow[]> {
  const rows = await db
    .select({
      id: qrShows.id,
      title: qrShows.title,
      startsAt: qrShows.startsAt,
      intervalAt: qrShows.intervalAt,
      endsAt: qrShows.endsAt,
      isCancelled: qrShows.isCancelled,
    })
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
    .map((s) => ({
      id: s.id,
      title: s.title,
      startsAt: s.startsAt,
      intervalAt: s.intervalAt,
      endsAt: s.endsAt,
      deliveries: deliveryChoices(s, now, windows, enabled),
    }))
    .filter((s) => s.deliveries.length > 0);
}

/** Quantities of each menu item ordered by QR on a business day (cancelled orders don't count). */
export async function soldToday(
  t: DataTables,
  businessDate: string,
  itemIds?: string[],
  runner: Pick<Tx, "select"> | typeof db = db,
): Promise<Map<string, number>> {
  const rows = await (runner as typeof db)
    .select({ id: t.qrOrderItems.menuItemId, qty: sql<number>`sum(${t.qrOrderItems.quantity})::int` })
    .from(t.qrOrderItems)
    .innerJoin(t.qrOrders, eq(t.qrOrders.id, t.qrOrderItems.orderId))
    .where(
      and(
        eq(t.qrOrders.businessDate, businessDate),
        ne(t.qrOrders.status, "cancelled"),
        itemIds?.length ? inArray(t.qrOrderItems.menuItemId, itemIds) : undefined,
      ),
    )
    .groupBy(t.qrOrderItems.menuItemId);
  return new Map(rows.map((r) => [r.id, r.qty]));
}

/** How long a checkout someone is paying for keeps its items of a daily limit. */
export const HOLD_MINUTES = 15;

/**
 * Quantities in checkouts being paid right now, of other phones than `device`. Only a phone's newest
 * one counts: a guest who changes their order (or keeps opening new ones) holds its items once.
 */
async function heldNow(t: DataTables, itemIds: string[], device: string | null, runner: Pick<Tx, "execute"> | typeof db = db): Promise<Map<string, number>> {
  const p = t.qrOnlinePayments;
  const { rows } = await runner.execute(sql`
    select l->>'itemId' as id, sum((l->>'quantity')::int)::int as qty
    from (
      select distinct on (coalesce(${p.request}->>'device', ${p.id}::text)) ${p.request} as request
      from ${p}
      where ${p.status} = 'created' and ${p.createdAt} > now() - make_interval(mins => ${HOLD_MINUTES})
        and (${device}::text is null or ${p.request}->>'device' is distinct from ${device}::text)
      order by coalesce(${p.request}->>'device', ${p.id}::text), ${p.createdAt} desc
    ) held, jsonb_array_elements(held.request->'lines') l
    where l->>'itemId' in (${sql.join(
      itemIds.map((id) => sql`${id}`),
      sql`, `,
    )})
    group by 1`);
  return new Map((rows as { id: string; qty: number }[]).map((r) => [r.id, Number(r.qty)]));
}

export type DailyLimit = { itemId: string; name: string; limit: number };

/** Throws when the lines want more of an item than is left of its daily limit. */
export async function checkDailyLimits(
  t: DataTables,
  tx: Tx,
  limits: readonly DailyLimit[],
  lines: readonly { itemId: string; quantity: number }[],
  device: string | null,
): Promise<void> {
  const ids = limits.map((l) => l.itemId);
  const sold = await soldToday(t, getBusinessDate(), ids, tx);
  const held = await heldNow(t, ids, device, tx);
  for (const { itemId, name, limit } of limits) {
    const want = lines.reduce((n, l) => (l.itemId === itemId ? n + l.quantity : n), 0);
    const left = limit - (sold.get(itemId) ?? 0) - (held.get(itemId) ?? 0);
    if (want > left)
      throw new UserError(left > 0 ? `Only ${left} ${name} left today. Change the quantity to continue.` : `${name} just sold out. Remove it to continue.`);
  }
}

/** The sizes in use of menu items, by item, in order. */
async function sizesOf(itemIds: string[]): Promise<Map<string, GuestSize[]>> {
  const map = new Map<string, GuestSize[]>();
  if (itemIds.length === 0) return map;
  const rows = await db
    .select({ itemId: qrMenuItemSizes.menuItemId, id: qrMenuItemSizes.id, name: qrMenuItemSizes.name, pricePaise: qrMenuItemSizes.pricePaise })
    .from(qrMenuItemSizes)
    .where(and(inArray(qrMenuItemSizes.menuItemId, itemIds), eq(qrMenuItemSizes.isActive, true)))
    .orderBy(asc(qrMenuItemSizes.displayOrder));
  for (const { itemId, ...size } of rows) map.set(itemId, [...(map.get(itemId) ?? []), size]);
  return map;
}

/** The guest menu: active categories with their active items (sold-out ones, and ones at their daily limit, shown greyed out). */
export async function guestMenu(t: DataTables): Promise<GuestMenu> {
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
      photoId: qrMenuItems.photoId,
    })
    .from(qrMenuItems)
    .innerJoin(qrCategories, eq(qrCategories.id, qrMenuItems.categoryId))
    .where(and(eq(qrMenuItems.isActive, true), eq(qrCategories.isActive, true)))
    .orderBy(asc(qrCategories.displayOrder), asc(qrMenuItems.displayOrder), asc(qrMenuItems.name));
  const limited = rows.filter((r) => r.dailyLimit !== null).map((r) => r.id);
  const [sold, sizes] = await Promise.all([
    limited.length ? soldToday(t, getBusinessDate(), limited) : new Map<string, number>(),
    sizesOf(rows.map((r) => r.id)),
  ]);
  const menu: GuestMenu = [];
  for (const r of rows) {
    let cat = menu.find((c) => c.id === r.categoryId);
    if (!cat) menu.push((cat = { id: r.categoryId, name: r.categoryName, items: [] }));
    const left = r.dailyLimit === null ? Infinity : r.dailyLimit - (sold.get(r.id) ?? 0);
    cat.items.push({
      id: r.id,
      name: r.name,
      description: r.description,
      pricePaise: r.pricePaise,
      isVeg: r.isVeg,
      isAvailable: r.isAvailable && left > 0,
      photoId: r.photoId,
      sizes: sizes.get(r.id) ?? [],
    });
  }
  return menu;
}

/** Guests pay online before their order is made, so they can order only with working Razorpay keys. */
export async function canPayOnline(setting: QrSetting): Promise<boolean> {
  return setting.onlinePayments && (await loadPaymentKeys()) !== null;
}

/* ---------------------------------------------------------------- */
/* Checking and placing an order (public)                            */
/* ---------------------------------------------------------------- */

export type PlaceInput = {
  token: string;
  /** Only while show times are used. */
  showId: string | null;
  delivery: Delivery;
  seat: string;
  guestName: string;
  guestPhone: string;
  notes: string;
  lines: CartLine[];
  /** The total the guest saw. They never pay another one: prices are the menu's, and a different total is refused. */
  totalPaise: number;
  idempotencyKey: string;
  /** The checkout this phone opened before, when nothing is known to have come of it: it may be paid after all. */
  previousKey: string | null;
  /** A random id kept on the guest's phone, for the limit on orders per phone. */
  device: string | null;
  /** The spend target the guest's bill showed (./spend-target.ts), if any: `totalPaise` has its money off once reached. */
  spendTargetId?: string | null;
};

/**
 * Per window. Checkouts: from one phone, from phones that keep no id, and from one network for one
 * screen (a hall's Wi-Fi and mobile networks put many guests behind one address, so it is high).
 * `tries` counts every checkout from a network, also ones that aren't right, only to stop a flood.
 * Paid orders for one screen: see `screenOrderLimit`.
 */
const LIMITS = { perPhone: 6, noPhone: 20, perNetwork: 80, tries: 400, windowMinutes: 15 };

/** Orders paid for a screen in the window. Checkouts nobody paid don't count, or anyone could close a screen by opening many. */
function paidLately(t: DataTables, screenId: string): Promise<number> {
  const since = sql`now() - make_interval(mins => ${LIMITS.windowMinutes})`;
  // Every order made since was also changed since, and that has an index.
  return db.$count(t.qrOrders, and(eq(t.qrOrders.screenId, screenId), gt(t.qrOrders.updatedAt, since), gt(t.qrOrders.createdAt, since)));
}

const DEVICE = /^[\w-]{16,64}$/;
/** Matches no spend target: orders without one update nothing. */
const NO_TARGET = "00000000-0000-0000-0000-000000000000";

/** Stock products one of a line uses: kept with the order, so past days don't change with the menu. */
export type StockUse = { productId: string; name: string; unit: string; quantity: number };

/** A checked, priced checkout: everything needed to save the order, kept with its payment. */
export type Checked = {
  device?: string | null;
  /** The checkout the guest opened instead of this one (its payment's id). */
  replacedBy?: string;
  screenId: string;
  screenName: string;
  showId: string | null;
  showTitle: string | null;
  workflow: Workflow;
  /** The section serving the guest's seat (or the counter they collect from). */
  serveSectionId: string | null;
  delivery: Delivery;
  seat: string | null;
  guestName: string;
  guestPhone: string | null;
  notes: string | null;
  /** `prepSectionId` makes it; `sectionId` handles it (absent in checkouts kept before there was a difference). */
  lines: (PricedLine & { prepSectionId: string | null; sectionId?: string | null; stock?: StockUse[] })[];
  subtotalPaise: number;
  /** Money off from a spend target, and which one (absent in checkouts kept before there were any). */
  discountPaise?: number;
  spendTargetId?: string | null;
};

/** What the guest pays for a checked order: its subtotal less any money off. */
export const payablePaise = (c: Pick<Checked, "subtotalPaise" | "discountPaise">) => c.subtotalPaise - (c.discountPaise ?? 0);

export const PRICE_CHANGED = "A price just changed. Check the new total, then tap Pay again.";

/** Checks a guest's checkout against the screen, the show, the menu and the limits on orders. Daily limits are left to the caller (`checkDailyLimits`). */
export async function checkCheckout(t: DataTables, input: PlaceInput, setting: QrSetting): Promise<{ checked: Checked; limits: DailyLimit[] }> {
  if (!setting.guestsCanOrder) throw new UserError("Ordering from your seat isn't open right now. Please visit the counter.");
  if (setting.paused) throw new UserError(setting.pauseNote ?? "We've stopped taking orders for a little while. Please try again soon, or visit the counter.");
  if (!/^[\w-]{8,64}$/.test(input.idempotencyKey)) throw new UserError("Something went wrong. Refresh the page and try again.");
  const ip = await clientIp();
  tidyRateLimits();
  const [notFlooding, screen] = await Promise.all([underLimit(`tries:${ip}`, LIMITS.tries, LIMITS.windowMinutes), screenByToken(input.token)]);
  if (!notFlooding) throw new UserError("Too many tries just now. Please wait a few minutes, or visit the counter.");
  if (!screen) throw new UserError("This QR code isn't taking orders. Please ask the staff.");

  const guestName = input.guestName.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!guestName) throw new UserError("Enter your name so the staff can find you.");
  const phone = cleanPhone(input.guestPhone);
  if (phone === null) throw new UserError("Enter a 10-digit mobile number, or leave it empty.");

  let show: GuestShow | null = null;
  if (setting.useShows) {
    show = (await orderableShows(screen.id, setting.windows, setting.deliveries)).find((x) => x.id === input.showId) ?? null;
    if (!show) throw new UserError("This show isn't taking orders any more. Reload the page to see what's open.");
    if (!show.deliveries.includes(input.delivery)) throw new UserError("That delivery time has closed. Pick another one.");
  } else if (!deliveriesNow(setting.deliveries, false).includes(input.delivery)) {
    throw new UserError("That way of getting your order isn't offered any more. Pick another one.");
  }
  let seat: string | null = null;
  if (input.delivery !== "collect") {
    seat = normalizeSeat(screen.seatRows, input.seat);
    if (!seat) throw new UserError("Pick your seat as printed on your ticket, like F12.");
    if (screen.blockedSeats.includes(seat)) throw new UserError(`Seat ${seat} isn't in use. Check your ticket and pick your seat again.`);
  }

  const itemIds = input.lines.map((l) => l.itemId).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const [menuRows, sizes, makers, sectionsInUse, links] = await Promise.all([
    itemIds.length === 0
      ? []
      : db
          .select({
            id: qrMenuItems.id,
            name: qrMenuItems.name,
            pricePaise: qrMenuItems.pricePaise,
            isAvailable: qrMenuItems.isAvailable,
            isActive: qrMenuItems.isActive,
            catActive: qrCategories.isActive,
            dailyLimit: qrMenuItems.dailyLimit,
          })
          .from(qrMenuItems)
          .innerJoin(qrCategories, eq(qrCategories.id, qrMenuItems.categoryId))
          .where(inArray(qrMenuItems.id, itemIds)),
    sizesOf(itemIds),
    itemIds.length === 0 ? [] : db.select().from(qrMenuItemSections).where(inArray(qrMenuItemSections.menuItemId, itemIds)),
    deliverySections(),
    stockUses(itemIds),
  ]);
  const menu = new Map<string, MenuPrice>(
    menuRows
      .filter((m) => m.isActive && m.catActive)
      .map((m) => [m.id, { name: m.name, pricePaise: m.pricePaise, isAvailable: m.isAvailable, sizes: sizes.get(m.id) }]),
  );
  let priced: ReturnType<typeof priceLines>;
  try {
    priced = priceLines(input.lines, menu);
  } catch (e) {
    return asUser(e);
  }
  const device = input.device && DEVICE.test(input.device) ? input.device : null;
  const target =
    setting.spendTarget && input.spendTargetId
      ? await usableTarget(t, input.spendTargetId, { screenId: screen.id, scope: targetScope(show?.id ?? null), device, seat })
      : null;
  const discountPaise = discountFor(target, priced.subtotalPaise);
  if (priced.subtotalPaise - discountPaise !== input.totalPaise) throw new UserError(PRICE_CHANGED);
  const order = sectionsInUse.map((x) => x.id);
  const active = new Set(order);
  const serving = servingSection(screen, seat, active);
  const main = servingSection(screen, null, active);
  const sectionFor = (itemId: string) =>
    routeItem(
      makers.filter((m) => m.menuItemId === itemId).map((m) => m.sectionId),
      serving,
      main,
      order,
    );
  // Counted last, so only orders that can go through use up the limit.
  const [phoneOk, networkOk, paid] = await Promise.all([
    device === null
      ? underLimit(`nophone:${screen.id}:${ip}`, LIMITS.noPhone, LIMITS.windowMinutes)
      : underLimit(`phone:${device}`, LIMITS.perPhone, LIMITS.windowMinutes),
    underLimit(`network:${screen.id}:${ip}`, LIMITS.perNetwork, LIMITS.windowMinutes),
    paidLately(t, screen.id),
  ]);
  if (!phoneOk) throw new UserError("You've placed several orders just now. Please wait a few minutes, or visit the counter.");
  if (!networkOk || paid >= screenOrderLimit(screen.seatRows)) throw new UserError("We're very busy right now. Please order at the counter.");
  const checked: Checked = {
    device,
    screenId: screen.id,
    screenName: screen.name,
    showId: show?.id ?? null,
    showTitle: show?.title ?? null,
    workflow: setting.workflow,
    serveSectionId: serving,
    delivery: input.delivery,
    seat,
    guestName,
    guestPhone: phone || null,
    notes: input.notes.trim().slice(0, 200) || null,
    lines: priced.lines.map((l) => {
      const prepSectionId = sectionFor(l.itemId);
      return { ...l, prepSectionId, sectionId: handlerOf(prepSectionId, setting.handledBy, active), stock: links(l.itemId, l.sizeId) };
    }),
    subtotalPaise: priced.subtotalPaise,
    ...(discountPaise > 0 && { discountPaise, spendTargetId: target!.id }),
  };
  return { checked, limits: menuRows.filter((m) => m.dailyLimit !== null).map((m) => ({ itemId: m.id, name: m.name, limit: m.dailyLimit! })) };
}

/** The stock products of menu items now: what one of an item uses, in a size (a large may use twice a regular). */
async function stockUses(itemIds: string[]): Promise<(itemId: string, sizeId: string | null) => StockUse[]> {
  if (itemIds.length === 0) return () => [];
  const [links, factors] = await Promise.all([
    db
      .select({
        itemId: qrMenuItemProducts.menuItemId,
        productId: products.id,
        name: products.productName,
        unit: products.unit,
        quantity: qrMenuItemProducts.quantity,
      })
      .from(qrMenuItemProducts)
      .innerJoin(products, eq(products.id, qrMenuItemProducts.productId))
      .where(inArray(qrMenuItemProducts.menuItemId, itemIds)),
    db.select({ id: qrMenuItemSizes.id, factor: qrMenuItemSizes.stockFactor }).from(qrMenuItemSizes).where(inArray(qrMenuItemSizes.menuItemId, itemIds)),
  ]);
  const factorOf = new Map(factors.map((f) => [f.id, Number(f.factor)]));
  return (itemId, sizeId) =>
    links
      .filter((l) => l.itemId === itemId)
      .map(({ productId, name, unit, quantity }) => ({ productId, name, unit, quantity: Number(quantity) * (sizeId ? (factorOf.get(sizeId) ?? 1) : 1) }));
}

export type Placed = { id: string; guestKey: string; number: number };

export async function orderByKey(t: DataTables, idempotencyKey: string): Promise<Placed | undefined> {
  const [row] = await db
    .select({ id: t.qrOrders.id, guestKey: t.qrOrders.guestKey, number: t.qrOrders.number })
    .from(t.qrOrders)
    .where(eq(t.qrOrders.idempotencyKey, idempotencyKey));
  return row;
}

/** Thrown when a payment was already put down as money to give back: it makes no order any more. */
export class PaymentTooLate extends Error {}

/** Marks the failed cast that stops `insertOrder` when the payment is already money to give back. */
const TOO_LATE = "QR_PAYMENT_TOO_LATE ";
/** The same, for a checkout that isn't paid. */
const NOT_PAID = "QR_NOT_PAID ";

/**
 * Whether the database stopped the save with that cast: the error itself or its cause (Drizzle wraps
 * it) is Postgres's "invalid input syntax" (22P02) naming the marker. Only the database's own message
 * counts, because a wrapper's message also lists the query's parameters, the marker among them.
 */
export function stoppedTooLate(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e && typeof e === "object" && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const { code, message } = e as { code?: unknown; message?: unknown };
    if (code === "22P02" && typeof message === "string" && message.includes(TOO_LATE)) return true;
  }
  return false;
}

/**
 * Saves a paid order (numbered per business day), its lines, history and audit row, in one
 * transaction. The payment's row is locked, so it becomes an order or money to give back, never both.
 * That row, not the caller, says whether it is paid, in full; migration 0041
 * makes the database itself refuse an order without such a row.
 */
export async function insertOrder(t: DataTables, c: Checked, payment: { id: string; paidAt: Date | null }): Promise<Placed> {
  const idempotencyKey = `pay-${payment.id}`;
  const day = getBusinessDate();
  const guestKey = randomBytes(16).toString("base64url");
  const split = splitParts(
    c.lines.map((l) => ({ ...l, sectionId: l.sectionId === undefined ? l.prepSectionId : l.sectionId })),
    c.serveSectionId ?? null,
  );
  const orderId = randomUUID();
  const counters = t.qrOrderCounters;
  const p = t.qrOnlinePayments;
  const isPaid = and(
    eq(p.status, "paid"),
    isNotNull(p.razorpayPaymentId),
    eq(p.amountPaise, payablePaise(c)),
    // The same kind of key as the saved ones: a test payment makes nothing once live keys are in use (`sameKind`).
    sql`left(${p.keyId}, 9) = (select left(${qrPaymentSettings.keyId}, 9) from ${qrPaymentSettings})`,
  );
  try {
    // One round trip, one transaction (`atomic`). The day's counter row is locked from its update to
    // the commit, so every paid order queues on it: over a WebSocket transaction that lock was held
    // for seven more round trips and orders jammed near 9 a second; here it is held for microseconds.
    const results = await atomic([
      // The payment's row is locked, so it becomes an order or money to give back, never both (refunds.ts locks it too).
      // Not paid: this cast fails and nothing is saved.
      db
        .select({ paid: sql<number>`case when ${isPaid} then 1 else (${NOT_PAID}::text || ${p.id}::text)::int end` })
        .from(p)
        .where(eq(p.id, payment.id))
        .for("update"),
      // Already put down as money to give back: this cast fails and nothing is saved.
      db
        .select({ stop: sql<number>`(${TOO_LATE}::text || ${t.qrRefunds.id}::text)::int` })
        .from(t.qrRefunds)
        .where(and(eq(t.qrRefunds.onlinePaymentId, payment.id), eq(t.qrRefunds.kind, "late"))),
      db
        .insert(counters)
        .values({ businessDate: day, last: 1 })
        .onConflictDoUpdate({ target: counters.businessDate, set: { last: sql`${counters.last} + 1` } }),
      db
        .insert(t.qrOrders)
        .values({
          id: orderId,
          businessDate: day,
          number: sql`(select ${counters.last} from ${counters} where ${counters.businessDate} = ${day})`,
          showId: c.showId,
          workflow: c.workflow,
          serveSectionId: c.serveSectionId,
          screenId: c.screenId,
          delivery: c.delivery,
          seat: c.seat,
          guestName: c.guestName,
          guestPhone: c.guestPhone,
          notes: c.notes,
          subtotalPaise: c.subtotalPaise,
          discountPaise: c.discountPaise ?? 0,
          idempotencyKey,
          guestKey,
          paidAt: payment.paidAt ?? new Date(),
          paymentMethod: "online",
        })
        .returning({ id: t.qrOrders.id, number: t.qrOrders.number, guestKey: t.qrOrders.guestKey, createdAt: t.qrOrders.createdAt }),
      db.insert(t.qrOrderItems).values(
        split.lines.map((l) => ({
          orderId,
          menuItemId: l.itemId,
          sizeId: l.sizeId,
          sizeName: l.sizeName,
          name: l.name,
          pricePaise: l.pricePaise,
          quantity: l.quantity,
          notes: l.notes,
          prepSectionId: l.prepSectionId,
          partNo: l.partNo,
          stock: l.stock ?? null,
        })),
      ),
      db.insert(t.qrOrderParts).values(split.parts.map((p) => ({ orderId, ...p }))),
      db.insert(t.qrOrderEvents).values({ orderId, fromStatus: null, toStatus: "placed", note: "Paid online" }),
      db.update(t.qrOnlinePayments).set({ orderId }).where(eq(t.qrOnlinePayments.id, payment.id)),
      // The spend target is used. A second checkout that raced this one keeps the money off it was paid with.
      db
        .update(t.qrSpendTargets)
        .set({ orderId })
        .where(and(eq(t.qrSpendTargets.id, c.spendTargetId ?? NO_TARGET), isNull(t.qrSpendTargets.orderId))),
      db.insert(t.auditLogs).values({
        userId: null,
        action: "QR_ORDER_PAID_ONLINE",
        entityType: "qr_order",
        entityId: orderId,
        newValue: sql`jsonb_build_object('number', (select ${counters.last} from ${counters} where ${counters.businessDate} = ${day})) || ${JSON.stringify({
          screen: c.screenName,
          ...(c.showTitle && { show: c.showTitle }),
          delivery: c.delivery,
          seat: c.seat,
          subtotalPaise: c.subtotalPaise,
          ...(c.discountPaise && { discountPaise: c.discountPaise }),
          items: c.lines.map((l) => `${l.quantity} x ${itemLabel(l.name, l.sizeName)}`),
          paid: "online",
        })}::jsonb`,
      }),
    ]);
    const placed = (results[3] as { id: string; number: number; guestKey: string; createdAt: Date }[])[0]!;
    const { createdAt, ...placedOrder } = placed;
    const where = c.seat ? `${c.screenName} · Seat ${c.seat}` : c.screenName;
    after(async () => {
      const [{ hideGuest }, names, { runs, now }] = await Promise.all([getQrSetting(), sectionNames(), recentRuns(t)]);
      // A section in Interval Mode or timer mode isn't told of each order: they come as one group.
      const grouped = (sectionId: string | null) => sectionId !== null && batchOf(runs, sectionId, createdAt, now) !== null;
      const requested = requestedParts({
        workflow: c.workflow,
        serveSectionId: c.serveSectionId ?? null,
        parts: split.parts.map((p) => ({ ...p, status: "placed" as const })),
      }).map((p) => p.partNo);
      const from = hideGuest && c.serveSectionId ? names[c.serveSectionId] : undefined;
      await Promise.all(
        split.parts
          .filter((p) => !grouped(p.sectionId))
          .map((p) =>
            notifyStaff("new", {
              number: placed.number,
              where: from && requested.includes(p.partNo) ? `From ${from}` : where,
              sectionId: p.sectionId,
              items: split.lines
                .filter((l) => l.partNo === p.partNo)
                .map((l) => `${l.quantity}× ${itemLabel(l.name, l.sizeName)}`)
                .join(", "),
            }),
          ),
      );
    });
    return placedOrder;
  } catch (error) {
    if (error instanceof PaymentTooLate) throw error;
    if (stoppedTooLate(error)) throw new PaymentTooLate();
    // Two taps raced: the second returns the first one's order.
    const winner = await orderByKey(t, idempotencyKey);
    if (winner) return winner;
    throw error;
  }
}

/* ---------------------------------------------------------------- */
/* Reading orders                                                    */
/* ---------------------------------------------------------------- */

export type OrderLine = { id: string; name: string; pricePaise: number; quantity: number; notes: string | null; prepSectionId: string | null; partNo: number };
export type OrderPart = { partNo: number; sectionId: string | null; status: OrderStatus; printedAt: Date | null; pickedUpAt: Date | null };
/** One step in an order's life: of the whole order (`partNo` null) or of one section's part. `by` null: the guest. */
export type OrderEvent = { at: Date; partNo: number | null; to: OrderStatus; by: string | null; note: string | null };
export type OrderView = {
  id: string;
  number: number;
  businessDate: string;
  status: OrderStatus;
  delivery: Delivery;
  seat: string | null;
  screenName: string;
  workflow: Workflow;
  serveSectionId: string | null;
  serveSectionName: string | null;
  showTitle: string | null;
  intervalAt: Date | null;
  guestName: string;
  guestPhone: string | null;
  notes: string | null;
  subtotalPaise: number;
  /** Money off from a spend target: the guest paid `subtotalPaise` less this. */
  discountPaise: number;
  paid: boolean;
  paymentMethod: PaidVia | null;
  paidAt: Date | null;
  paidByName: string | null;
  /** Cash the guest must get back for what was cancelled, and whether they have it. */
  refund: { paise: number; given: boolean } | null;
  razorpayPaymentId: string | null;
  handedOverByName: string | null;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: OrderLine[];
  parts: OrderPart[];
  /** Oldest first. */
  events: OrderEvent[];
};

async function loadOrders(t: DataTables, where: SQL | undefined, order: "asc" | "desc", limit: number): Promise<OrderView[]> {
  const paidBy = sql<string | null>`(select ${users.fullName} from ${users} where ${users.id} = ${t.qrOrders.paidBy})`;
  const handedBy = sql<string | null>`(select ${users.fullName} from ${users} where ${users.id} = ${t.qrOrders.handedOverBy})`;
  const paymentId = sql<
    string | null
  >`(select ${t.qrOnlinePayments.razorpayPaymentId} from ${t.qrOnlinePayments} where ${t.qrOnlinePayments.orderId} = ${t.qrOrders.id} limit 1)`;
  const rows = await db
    .select({
      id: t.qrOrders.id,
      number: t.qrOrders.number,
      razorpayPaymentId: paymentId,
      businessDate: t.qrOrders.businessDate,
      status: t.qrOrders.status,
      delivery: t.qrOrders.delivery,
      seat: t.qrOrders.seat,
      screenName: qrScreens.name,
      workflow: t.qrOrders.workflow,
      serveSectionId: t.qrOrders.serveSectionId,
      serveSectionName: sections.name,
      showTitle: qrShows.title,
      intervalAt: qrShows.intervalAt,
      guestName: t.qrOrders.guestName,
      guestPhone: t.qrOrders.guestPhone,
      notes: t.qrOrders.notes,
      subtotalPaise: t.qrOrders.subtotalPaise,
      discountPaise: t.qrOrders.discountPaise,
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
    .leftJoin(qrShows, eq(qrShows.id, t.qrOrders.showId))
    .leftJoin(sections, eq(sections.id, t.qrOrders.serveSectionId))
    .where(where)
    .orderBy(order === "asc" ? asc(t.qrOrders.createdAt) : desc(t.qrOrders.createdAt))
    .limit(limit);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [items, parts, events, refunds] = await Promise.all([
    db.select().from(t.qrOrderItems).where(inArray(t.qrOrderItems.orderId, ids)),
    db
      .select({
        orderId: t.qrOrderParts.orderId,
        partNo: t.qrOrderParts.partNo,
        sectionId: t.qrOrderParts.sectionId,
        status: t.qrOrderParts.status,
        printedAt: t.qrOrderParts.printedAt,
        pickedUpAt: t.qrOrderParts.pickedUpAt,
      })
      .from(t.qrOrderParts)
      .where(inArray(t.qrOrderParts.orderId, ids))
      .orderBy(asc(t.qrOrderParts.partNo)),
    db
      .select({
        orderId: t.qrOrderEvents.orderId,
        partNo: t.qrOrderEvents.partNo,
        to: t.qrOrderEvents.toStatus,
        note: t.qrOrderEvents.note,
        at: t.qrOrderEvents.createdAt,
        by: users.fullName,
      })
      .from(t.qrOrderEvents)
      .leftJoin(users, eq(users.id, t.qrOrderEvents.userId))
      .where(inArray(t.qrOrderEvents.orderId, ids))
      .orderBy(asc(t.qrOrderEvents.createdAt), asc(t.qrOrderEvents.partNo)),
    db
      .select({
        orderId: t.qrRefunds.orderId,
        paise: sql<number>`sum(${t.qrRefunds.amountPaise})`.mapWith(Number),
        given: sql<boolean>`bool_and(${t.qrRefunds.givenAt} is not null)`,
      })
      .from(t.qrRefunds)
      .where(and(inArray(t.qrRefunds.orderId, ids), eq(t.qrRefunds.kind, "cancelled")))
      .groupBy(t.qrRefunds.orderId),
  ]);
  const refundOf = new Map(refunds.map((r) => [r.orderId, { paise: r.paise, given: r.given }]));
  const status = (v: string): OrderStatus => (isOrderStatus(v) ? v : "placed");
  return rows.map((r) => ({
    ...r,
    status: status(r.status),
    workflow: isWorkflow(r.workflow) ? r.workflow : "parts",
    delivery: r.delivery as Delivery,
    paid: r.paidAt !== null,
    paymentMethod: r.paymentMethod as PaidVia | null,
    refund: refundOf.get(r.id) ?? null,
    items: items
      .filter((i) => i.orderId === r.id)
      .map((i) => ({
        id: i.id,
        name: itemLabel(i.name, i.sizeName),
        pricePaise: i.pricePaise,
        quantity: i.quantity,
        notes: i.notes,
        prepSectionId: i.prepSectionId,
        partNo: i.partNo,
      })),
    parts: parts
      .filter((p) => p.orderId === r.id)
      .map((p) => ({ partNo: p.partNo, sectionId: p.sectionId, status: status(p.status), printedAt: p.printedAt, pickedUpAt: p.pickedUpAt })),
    events: events.filter((e) => e.orderId === r.id).map((e) => ({ at: e.at, partNo: e.partNo, to: status(e.to), by: e.by, note: e.note })),
  }));
}

/** The business day's orders still in progress, oldest first (the Orders screen). Older ones are in `getLeftOpen`. */
export async function getOpenOrders(): Promise<OrderView[]> {
  const t = await dataTables();
  return loadOrders(t, and(inArray(t.qrOrders.status, [...OPEN_STATUSES]), eq(t.qrOrders.businessDate, getBusinessDate())), "asc", 2000);
}

/** Orders of earlier days nobody finished, oldest first. They are never closed by themselves: the office delivers or cancels each. */
export async function getLeftOpen(): Promise<OrderView[]> {
  const t = await dataTables();
  return loadOrders(t, leftOpen(t), "asc", 200);
}
const leftOpen = (t: DataTables) => and(inArray(t.qrOrders.status, [...OPEN_STATUSES]), lt(t.qrOrders.businessDate, getBusinessDate()));

export async function countLeftOpen(): Promise<number> {
  const t = await dataTables();
  return db.$count(t.qrOrders, leftOpen(t));
}

/** Orders that arrived from `from` up to, not including, `to`, whatever their status, oldest first (an Interval Mode group's KOTs). */
export async function getOrdersBetween(from: Date, to: Date): Promise<OrderView[]> {
  const t = await dataTables();
  return loadOrders(t, and(gte(t.qrOrders.createdAt, from), lt(t.qrOrders.createdAt, to)), "asc", 2000);
}

/** A business day's orders, newest first (the office's orders board). */
export async function getDayOrders(businessDate: string): Promise<OrderView[]> {
  const t = await dataTables();
  return loadOrders(t, eq(t.qrOrders.businessDate, businessDate), "desc", 5000);
}

/**
 * A short stamp of what the staff screens show: it changes whenever an order is placed or changed,
 * a ticket prints, ordering is paused, an option changes, or money is given back. The screens ask
 * for it every few seconds and reload only when it changes (one query, instead of rebuilding the page).
 */
export async function qrBoardVersion(): Promise<string> {
  const t = await dataTables();
  const o = t.qrOrders;
  const setting = db
    .select({ at: sql`${appSettings.updatedAt}::text` })
    .from(appSettings)
    .where(eq(appSettings.key, QR_SETTING_KEY));
  const refunds = db
    .select({ n: sql`count(*)` })
    .from(t.qrRefunds)
    .where(isNull(t.qrRefunds.givenAt));
  const [row] = await db
    .select({
      at: sql<string | null>`max(${o.updatedAt})::text`,
      open: sql<number>`count(*) filter (where ${inArray(o.status, [...OPEN_STATUSES])})::int`,
      setting: sql<string | null>`(${setting})`,
      refunds: sql<number>`(${refunds})::int`,
      batches: runsStamp(t),
    })
    .from(o)
    .where(gt(o.updatedAt, sql`now() - interval '2 days'`));
  return [getBusinessDate(), row?.at ?? "-", row?.open ?? 0, row?.setting ?? "-", row?.refunds ?? 0, row?.batches ?? "-"].join("|");
}

const ORDER_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const GUEST_KEY = /^[\w-]{16,40}$/;

/** The guest tracker's stamp: when their order last changed (null without the right secret). */
export async function qrGuestVersion(id: string, key: string): Promise<string | null> {
  if (!ORDER_ID.test(id) || !GUEST_KEY.test(key)) return null;
  for (const t of BOTH_TABLES) {
    const [row] = await db
      .select({ at: sql<string>`${t.qrOrders.updatedAt}::text` })
      .from(t.qrOrders)
      .where(and(eq(t.qrOrders.id, id), eq(t.qrOrders.guestKey, key)));
    if (row) return row.at;
  }
  return null;
}

/** One order for the guest's tracker: only with the secret from their link. */
export async function getGuestOrder(id: string, key: string): Promise<OrderView | null> {
  if (!ORDER_ID.test(id) || !GUEST_KEY.test(key)) return null;
  for (const t of BOTH_TABLES) {
    const [order] = await loadOrders(t, and(eq(t.qrOrders.id, id), eq(t.qrOrders.guestKey, key)), "asc", 1);
    if (order) return order;
  }
  return null;
}

/**
 * The orders a guest's browser keeps in their history, newest first: only with each one's secret, and only those of
 * the last HISTORY_HOURS (./guest-history.ts). `version` changes whenever one of them does; `orders` is null when it
 * is still `seen`, so an open history page that asks again costs one small query.
 */
export async function getGuestOrders(
  refs: readonly { id: string; key: string }[],
  seen: string | null,
): Promise<{ version: string; orders: OrderView[] | null }> {
  const valid = refs.filter((r) => ORDER_ID.test(r.id) && GUEST_KEY.test(r.key)).slice(0, HISTORY_MAX);
  if (valid.length === 0) return { version: "", orders: [] };
  const mine = (t: DataTables) =>
    and(
      or(...valid.map((r) => and(eq(t.qrOrders.id, r.id), eq(t.qrOrders.guestKey, r.key)))),
      gt(t.qrOrders.createdAt, sql`now() - make_interval(hours => ${HISTORY_HOURS})`),
    );
  const stamps = await Promise.all(
    BOTH_TABLES.map((t) =>
      db
        .select({ at: sql<string>`${t.qrOrders.updatedAt}::text` })
        .from(t.qrOrders)
        .where(mine(t))
        .orderBy(asc(t.qrOrders.createdAt), asc(t.qrOrders.id)),
    ),
  );
  const version = stamps.map((rows) => rows.map((r) => r.at).join()).join("|");
  if (version === seen) return { version, orders: null };
  const found = await Promise.all(BOTH_TABLES.map((t, n) => (stamps[n]!.length ? loadOrders(t, mine(t), "desc", HISTORY_MAX) : [])));
  return { version, orders: found.flat().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()) };
}

export async function getOrder(id: string): Promise<OrderView | null> {
  if (!ORDER_ID.test(id)) return null;
  const t = await dataTables();
  const [order] = await loadOrders(t, eq(t.qrOrders.id, id), "asc", 1);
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
  /** The next status of some sections' parts (`partNos`), or of the whole order. */
  to?: OrderStatus;
  partNos?: readonly number[] | null;
  /** Parts fetched from the sections that made them, and what the order's log says about it. */
  pickedUp?: { partNos: readonly number[]; note: string };
  cancelReason?: string;
};

/**
 * Applies a checked change to an order that is still as the caller saw it (`from`), with its
 * event and audit rows, in one transaction. The order's row is locked, so two sections finishing
 * together both count. Fails when someone else changed the same thing first. Cancelling something
 * paid also records the cash to give back for it, and returns the amount.
 */
export async function changeOrder(
  from: Pick<OrderView, "id" | "status" | "parts">,
  change: Change,
  userId: string,
  action: AuditAction,
  note?: string,
): Promise<{ refundPaise: number }> {
  const orderId = from.id;
  const [t, log] = await Promise.all([dataTables(), auditTable()]);
  const partNos = change.partNos ?? null;
  const { pickupStep } = await getQrSetting();
  const done = await withTransaction(async (tx) => {
    const now = new Date();
    const stale = () => new UserError("Someone else just updated this order. The page now shows it as it is.");
    const [cur] = await tx
      .select({
        number: t.qrOrders.number,
        status: t.qrOrders.status,
        paidAt: t.qrOrders.paidAt,
        seat: t.qrOrders.seat,
        workflow: t.qrOrders.workflow,
        serveSectionId: t.qrOrders.serveSectionId,
        subtotalPaise: t.qrOrders.subtotalPaise,
        discountPaise: t.qrOrders.discountPaise,
      })
      .from(t.qrOrders)
      .where(eq(t.qrOrders.id, orderId))
      .for("update");
    if (!cur || cur.status === "cancelled") throw stale();
    const parts = await tx.select().from(t.qrOrderParts).where(eq(t.qrOrderParts.orderId, orderId));
    const moving = parts.filter((p) => partNos === null || partNos.includes(p.partNo));
    if (
      (moving.length === 0 && !change.pickedUp) ||
      (partNos !== null && moving.length !== partNos.length) ||
      (change.to && moving.some((p) => p.status !== from.parts.find((x) => x.partNo === p.partNo)?.status))
    )
      throw stale();

    const some = moving.length < parts.length;
    if (change.pickedUp) {
      const fetched = await tx
        .update(t.qrOrderParts)
        .set({ pickedUpAt: now, pickedUpBy: userId })
        .where(
          and(
            eq(t.qrOrderParts.orderId, orderId),
            inArray(t.qrOrderParts.partNo, [...change.pickedUp.partNos]),
            eq(t.qrOrderParts.status, "ready"),
            isNull(t.qrOrderParts.pickedUpAt),
          ),
        )
        .returning({ partNo: t.qrOrderParts.partNo });
      if (fetched.length !== change.pickedUp.partNos.length) throw stale();
      await tx.insert(t.qrOrderEvents).values({ orderId, partNo: null, fromStatus: cur.status, toStatus: "ready", userId, note: change.pickedUp.note });
    }
    let status = cur.status as OrderStatus;
    if (change.to && moving.length > 0) {
      const { to } = change;
      await tx
        .update(t.qrOrderParts)
        .set({ status: to, ...(to === "ready" && { readyAt: now }), ...(to === "served" && { handedOverAt: now, handedOverBy: userId }) })
        .where(
          and(
            eq(t.qrOrderParts.orderId, orderId),
            inArray(
              t.qrOrderParts.partNo,
              moving.map((p) => p.partNo),
            ),
          ),
        );
      status = combinedStatus(parts.map((p) => (moving.includes(p) ? to : (p.status as OrderStatus))));
      // Made by another section, but not fetched yet: not ready for the guest.
      const toFetch = requestedParts({
        workflow: isWorkflow(cur.workflow) ? cur.workflow : "parts",
        serveSectionId: cur.serveSectionId,
        parts: parts.map((p) => ({ ...p, status: p.status as OrderStatus })),
      }).some((p) => !p.pickedUpAt);
      if (status === "ready" && pickupStep && !change.pickedUp && toFetch) status = "preparing";
      const moved = status !== cur.status;
      const events = [
        ...(some || !moved ? moving.map((p) => ({ orderId, partNo: p.partNo, fromStatus: p.status, toStatus: to, userId, note: note ?? null })) : []),
        ...(moved ? [{ orderId, partNo: null, fromStatus: cur.status, toStatus: status, userId, note: note ?? null }] : []),
      ];
      if (events.length && !change.pickedUp) await tx.insert(t.qrOrderEvents).values(events);
    }
    if (change.pickedUp) status = "ready";
    await tx
      .update(t.qrOrders)
      .set({
        updatedAt: now,
        status,
        ...(status === "served" && { handedOverAt: now, handedOverBy: userId }),
        // Also when only a part was cancelled: the reason is shown with the order.
        ...(change.to === "cancelled" && { cancelReason: change.cancelReason ?? null }),
        ...(status === "cancelled" && { cancelledAt: now, cancelledBy: userId }),
      })
      .where(eq(t.qrOrders.id, orderId));
    let refundPaise = 0;
    if (change.to === "cancelled" && cur.paidAt) {
      const gone = moving.map((p) => p.partNo);
      const items = await tx
        .select({ partNo: t.qrOrderItems.partNo, pricePaise: t.qrOrderItems.pricePaise, quantity: t.qrOrderItems.quantity })
        .from(t.qrOrderItems)
        .where(eq(t.qrOrderItems.orderId, orderId));
      refundPaise = items.filter((i) => gone.includes(i.partNo)).reduce((sum, i) => sum + i.pricePaise * i.quantity, 0);
      // Money off from a spend target: give back the cancelled items' share, never more than was paid.
      if (cur.discountPaise > 0 && refundPaise > 0) {
        const [{ refunded }] = await tx
          .select({ refunded: sql<number>`coalesce(sum(${t.qrRefunds.amountPaise}), 0)`.mapWith(Number) })
          .from(t.qrRefunds)
          .where(and(eq(t.qrRefunds.orderId, orderId), eq(t.qrRefunds.kind, "cancelled")));
        refundPaise = cancelRefund({
          subtotalPaise: cur.subtotalPaise,
          discountPaise: cur.discountPaise,
          cancelledLinesPaise: refundPaise,
          refundedPaise: refunded,
          whole: status === "cancelled",
        });
      }
      const [payment] = await tx
        .select({ id: t.qrOnlinePayments.id, razorpayPaymentId: t.qrOnlinePayments.razorpayPaymentId })
        .from(t.qrOnlinePayments)
        .where(eq(t.qrOnlinePayments.orderId, orderId));
      if (refundPaise > 0) {
        await tx.insert(t.qrRefunds).values(
          refundRow("cancelled", {
            amountPaise: refundPaise,
            orderId,
            onlinePaymentId: payment?.id ?? null,
            razorpayPaymentId: payment?.razorpayPaymentId ?? null,
            reason: change.cancelReason ?? null,
            createdBy: userId,
          }),
        );
      }
    }
    await tx.insert(log).values({
      userId,
      action,
      entityType: "qr_order",
      entityId: orderId,
      oldValue: { status: cur.status, ...(some && moving[0] && { partStatus: moving[0].status }) },
      newValue: {
        number: cur.number,
        ...(change.to && { status }),
        ...(some && moving[0] && { sectionId: moving[0].sectionId, partStatus: change.to }),
        ...(refundPaise > 0 && { refundDuePaise: refundPaise }),
        ...(note && { note }),
      },
    });
    const shape = { workflow: isWorkflow(cur.workflow) ? cur.workflow : ("parts" as const), serveSectionId: cur.serveSectionId };
    const as = (p: (typeof parts)[number], to?: OrderStatus) => ({ partNo: p.partNo, sectionId: p.sectionId, status: to ?? (p.status as OrderStatus) });
    const waitedBefore = unfinishedParts({ ...shape, parts: parts.map((p) => as(p)) }).length > 0;
    const waitsNow = unfinishedParts({ ...shape, parts: parts.map((p) => as(p, moving.includes(p) ? change.to : undefined)) }).length > 0;
    return {
      refundPaise,
      number: cur.number,
      where: cur.seat ? `Seat ${cur.seat}` : "",
      // The last section is done: now it is the turn of the section that delivers the order.
      ready:
        change.to === "ready" && waitedBefore && !waitsNow
          ? { sectionId: cur.serveSectionId, from: requestedParts({ ...shape, parts: parts.map((p) => as(p)) }).map((p) => p.sectionId!) }
          : null,
    };
  });
  const { ready, refundPaise } = done;
  if (refundPaise > 0) after(() => alertRefundDue(refundPaise, `Order #${done.number} was cancelled`));
  if (ready) {
    after(async () => {
      const names = await sectionNames();
      const from = [...new Set(ready.from.map((id) => names[id] ?? "the other section"))].join(" and ");
      await notifyStaff("ready", { number: done.number, where: `Pick it up from ${from}`, items: done.where, sectionId: ready.sectionId });
    });
  }
  return { refundPaise };
}

/**
 * *Confirm the pick-up* was switched off: open orders whose every part is ready, but that were still
 * waiting for it, are ready now, so a guest who collects is told.
 */
export async function finishPickups(userId: string): Promise<void> {
  const t = await dataTables();
  const o = t.qrOrders;
  await db.execute(sql`
    with done as (
      update ${o} set status = 'ready', updated_at = now()
      where ${o.status} = 'preparing' and ${o.workflow} = 'parts'
        and not exists (select 1 from ${t.qrOrderParts} p where p.order_id = ${o.id} and p.status <> 'ready')
      returning ${o.id} as id
    )
    insert into ${t.qrOrderEvents} (order_id, from_status, to_status, user_id) select id, 'preparing', 'ready', ${userId} from done`);
}

/** A ticket printed or came back: the other open screens reload (`qrBoardVersion`). */
const touch = (t: DataTables, orderId: string) => db.update(t.qrOrders).set({ updatedAt: new Date() }).where(eq(t.qrOrders.id, orderId));

/**
 * Before a ticket prints: marks it printed. An automatic print (`once`) gets true only the first
 * time, so of all the open screens one prints it.
 */
export async function claimTicket(orderId: string, partNo: number, userId: string, once: boolean): Promise<boolean> {
  const t = await dataTables();
  const rows = await db
    .update(t.qrOrderParts)
    .set({ printedAt: new Date(), printedBy: userId })
    .where(and(eq(t.qrOrderParts.orderId, orderId), eq(t.qrOrderParts.partNo, partNo), once ? isNull(t.qrOrderParts.printedAt) : undefined))
    .returning({ partNo: t.qrOrderParts.partNo });
  if (rows.length > 0) await touch(t, orderId);
  return rows.length > 0;
}

/** Tickets printed another way (an Interval Mode group's KOTs): marked printed, so they don't print one by one. */
export async function markTicketsPrinted(list: readonly { orderId: string; partNo: number }[], userId: string): Promise<void> {
  if (list.length === 0) return;
  const t = await dataTables();
  const p = t.qrOrderParts;
  const which = or(...list.map((x) => and(eq(p.orderId, x.orderId), eq(p.partNo, x.partNo))));
  await db
    .update(p)
    .set({ printedAt: new Date(), printedBy: userId })
    .where(and(which, isNull(p.printedAt)));
}

/** The ticket didn't come out: it counts as not printed again. */
export async function releaseTicket(orderId: string, partNo: number, userId: string): Promise<void> {
  const t = await dataTables();
  const rows = await db
    .update(t.qrOrderParts)
    .set({ printedAt: null, printedBy: null })
    .where(and(eq(t.qrOrderParts.orderId, orderId), eq(t.qrOrderParts.partNo, partNo), eq(t.qrOrderParts.printedBy, userId)))
    .returning({ partNo: t.qrOrderParts.partNo });
  if (rows.length > 0) await touch(t, orderId);
}
