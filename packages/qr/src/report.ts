import "server-only";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@kg/db";
import { products, qrMenuItemProducts, qrMenuItemSizes, qrScreens, sections } from "@kg/db/schema";
import { BUSINESS_DAY_START_HOUR } from "@kg/core/dates";
import { dataTables } from "@kg/core/test-mode";
import type { Delivery } from "./seats";
import { itemLabel } from "./pricing";
import type { StockUse } from "./orders";

/*
 * The day's QR sales (Admin → QR sales and its Excel export): totals, items, the stock products
 * the items use (through the menu's product links), payment methods, screens, delivery choices,
 * hours, and how long orders took. What was cancelled, an order or a part of one, is left out of
 * sales. Staff also bill these sales in Vista, so they never go into Stock Closing or Cash & Card.
 */

export type Count = { label: string; orders: number; paise: number };
export type QrDayReport = {
  businessDate: string;
  orders: number;
  cancelled: number;
  salesPaise: number;
  /** Money off from spend targets on the day's orders (sales are after it). */
  discountPaise: number;
  /** Not paid: only orders from when guests could also pay at the counter. */
  unpaidPaise: number;
  /** Cash to give back to guests (cancelled, paid twice, or paid too late), and how much of it was given. */
  refunds: { count: number; paise: number; givenPaise: number };
  /** Orders still being made, ready or waiting (not served or cancelled). */
  open: number;
  items: { name: string; quantity: number; paise: number }[];
  products: { name: string; unit: string; quantity: number }[];
  /** Items with no stock product linked. */
  unlinked: string[];
  payments: Count[];
  screens: Count[];
  deliveries: Count[];
  hours: Count[];
  sections: { label: string; quantity: number }[];
  /** Minutes from placed to ready, and ready to served (median / slowest), over finished orders. */
  prep: { acceptMedian: number | null; acceptMax: number | null; deliverMedian: number | null; deliverMax: number | null; count: number };
};

const METHOD_LABEL: Record<string, string> = {
  online: "Paid online",
  cash: "Cash at counter",
  card: "Card at counter",
  upi: "UPI at counter",
  unpaid: "Not paid",
};
const DELIVERY_LABELS: Record<Delivery, string> = { seat: "To the seat", interval: "At the interval", collect: "Collect at counter" };

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2);
}

function add(map: Map<string, Count>, label: string, paise: number) {
  const c = map.get(label) ?? { label, orders: 0, paise: 0 };
  c.orders++;
  c.paise += paise;
  map.set(label, c);
}

export async function getQrDayReport(businessDate: string): Promise<QrDayReport> {
  const t = await dataTables();
  const cancelledPaise =
    sql<number>`coalesce((select sum(${t.qrRefunds.amountPaise}) from ${t.qrRefunds} where ${t.qrRefunds.orderId} = ${t.qrOrders.id} and ${t.qrRefunds.kind} = 'cancelled'), 0)`.mapWith(
      Number,
    );
  const refundsOfDay = db
    .select({
      count: sql<number>`count(*)::int`,
      paise: sql<number>`coalesce(sum(${t.qrRefunds.amountPaise}), 0)`.mapWith(Number),
      givenPaise: sql<number>`coalesce(sum(${t.qrRefunds.amountPaise}) filter (where ${t.qrRefunds.givenAt} is not null), 0)`.mapWith(Number),
    })
    .from(t.qrRefunds)
    .leftJoin(t.qrOrders, eq(t.qrOrders.id, t.qrRefunds.orderId))
    .where(
      sql`coalesce(${t.qrOrders.businessDate}, (${t.qrRefunds.createdAt} at time zone 'Asia/Kolkata' - make_interval(hours => ${BUSINESS_DAY_START_HOUR}))::date) = ${businessDate}`,
    );
  const ordersOfDay = db
    .select({
      id: t.qrOrders.id,
      status: t.qrOrders.status,
      delivery: t.qrOrders.delivery,
      screen: qrScreens.name,
      subtotalPaise: t.qrOrders.subtotalPaise,
      discountPaise: t.qrOrders.discountPaise,
      paidAt: t.qrOrders.paidAt,
      paymentMethod: t.qrOrders.paymentMethod,
      createdAt: t.qrOrders.createdAt,
      cancelledPaise,
    })
    .from(t.qrOrders)
    .innerJoin(qrScreens, eq(qrScreens.id, t.qrOrders.screenId))
    .where(eq(t.qrOrders.businessDate, businessDate))
    .orderBy(asc(t.qrOrders.number));
  const [all, [refunds]] = await Promise.all([ordersOfDay, refundsOfDay]);
  // What was paid (less money off), without the parts of an order that were cancelled.
  const orders = all.map((o) => ({ ...o, paise: o.subtotalPaise - o.discountPaise - (o.status === "cancelled" ? 0 : o.cancelledPaise) }));

  const live = orders.filter((o) => o.status !== "cancelled");
  const liveIds = live.map((o) => o.id);
  const report: QrDayReport = {
    businessDate,
    orders: live.length,
    cancelled: orders.length - live.length,
    salesPaise: live.reduce((s, o) => s + o.paise, 0),
    discountPaise: live.reduce((s, o) => s + o.discountPaise, 0),
    unpaidPaise: live.filter((o) => !o.paidAt).reduce((s, o) => s + o.paise, 0),
    refunds: refunds ?? { count: 0, paise: 0, givenPaise: 0 },
    open: live.filter((o) => o.status !== "served").length,
    items: [],
    products: [],
    unlinked: [],
    payments: [],
    screens: [],
    deliveries: [],
    hours: [],
    sections: [],
    prep: { acceptMedian: null, acceptMax: null, deliverMedian: null, deliverMax: null, count: 0 },
  };
  if (live.length === 0) return report;

  const payments = new Map<string, Count>();
  const screens = new Map<string, Count>();
  const deliveries = new Map<string, Count>();
  const hours = new Map<string, Count>();
  const hourOf = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: true });
  for (const o of live) {
    add(payments, METHOD_LABEL[o.paidAt ? (o.paymentMethod ?? "cash") : "unpaid"]!, o.paise);
    add(screens, o.screen, o.paise);
    add(deliveries, DELIVERY_LABELS[o.delivery as Delivery] ?? o.delivery, o.paise);
    add(hours, hourOf.format(o.createdAt).toUpperCase(), o.paise);
  }
  const byPaise = (a: Count, b: Count) => b.paise - a.paise;
  report.payments = [...payments.values()].sort(byPaise);
  report.screens = [...screens.values()].sort(byPaise);
  report.deliveries = [...deliveries.values()].sort(byPaise);
  report.hours = [...hours.values()];

  const lines = await db
    .select({
      menuItemId: t.qrOrderItems.menuItemId,
      name: t.qrOrderItems.name,
      sizeName: t.qrOrderItems.sizeName,
      stockFactor: qrMenuItemSizes.stockFactor,
      stock: t.qrOrderItems.stock,
      quantity: sql<number>`sum(${t.qrOrderItems.quantity})::int`,
      paise: sql<number>`sum(${t.qrOrderItems.quantity} * ${t.qrOrderItems.pricePaise})::int`,
      section: sections.name,
    })
    .from(t.qrOrderItems)
    .innerJoin(t.qrOrderParts, and(eq(t.qrOrderParts.orderId, t.qrOrderItems.orderId), eq(t.qrOrderParts.partNo, t.qrOrderItems.partNo)))
    .leftJoin(sections, eq(sections.id, t.qrOrderItems.prepSectionId))
    .leftJoin(qrMenuItemSizes, eq(qrMenuItemSizes.id, t.qrOrderItems.sizeId))
    .where(and(inArray(t.qrOrderItems.orderId, liveIds), ne(t.qrOrderParts.status, "cancelled")))
    .groupBy(t.qrOrderItems.menuItemId, t.qrOrderItems.name, t.qrOrderItems.sizeName, qrMenuItemSizes.stockFactor, t.qrOrderItems.stock, sections.name);
  const items = new Map<string, { menuItemId: string; name: string; quantity: number; paise: number }>();
  const secs = new Map<string, number>();
  // The stock products each line used are kept with the order; older orders count the menu's links of today.
  const prods = new Map<string, { name: string; unit: string; quantity: number }>();
  const count = (p: StockUse, times: number) => {
    const row = prods.get(p.productId) ?? { name: p.name, unit: p.unit, quantity: 0 };
    row.quantity = Math.round((row.quantity + p.quantity * times) * 1000) / 1000;
    prods.set(p.productId, row);
  };
  const linked = new Set<string>();
  const qtyByItem = new Map<string, number>();
  for (const l of lines) {
    // Each size is its own row.
    const key = `${l.menuItemId}|${l.sizeName ?? ""}`;
    const it = items.get(key) ?? { menuItemId: l.menuItemId, name: itemLabel(l.name, l.sizeName), quantity: 0, paise: 0 };
    it.quantity += l.quantity;
    it.paise += l.paise;
    items.set(key, it);
    const stock = l.stock as StockUse[] | null;
    if (stock) {
      for (const p of stock) count(p, l.quantity);
      if (stock.length) linked.add(l.menuItemId);
    }
    // A large may use twice the stock of a regular.
    else qtyByItem.set(l.menuItemId, (qtyByItem.get(l.menuItemId) ?? 0) + l.quantity * Number(l.stockFactor ?? 1));
    const s = l.section ?? "No section";
    secs.set(s, (secs.get(s) ?? 0) + l.quantity);
  }
  report.items = [...items.values()]
    .map(({ name, quantity, paise }) => ({ name, quantity, paise }))
    .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
  report.sections = [...secs.entries()].map(([label, quantity]) => ({ label, quantity })).sort((a, b) => b.quantity - a.quantity);

  const links =
    qtyByItem.size === 0
      ? []
      : await db
          .select({
            menuItemId: qrMenuItemProducts.menuItemId,
            productId: products.id,
            name: products.productName,
            unit: products.unit,
            quantity: qrMenuItemProducts.quantity,
          })
          .from(qrMenuItemProducts)
          .innerJoin(products, eq(products.id, qrMenuItemProducts.productId))
          .where(inArray(qrMenuItemProducts.menuItemId, [...qtyByItem.keys()]));
  for (const l of links) {
    count({ ...l, quantity: Number(l.quantity) }, qtyByItem.get(l.menuItemId) ?? 0);
    linked.add(l.menuItemId);
  }
  report.products = [...prods.values()].sort((a, b) => a.name.localeCompare(b.name));
  report.unlinked = [...items.values()].filter((it) => !linked.has(it.menuItemId)).map((it) => it.name);

  const events = await db
    .select({ orderId: t.qrOrderEvents.orderId, toStatus: t.qrOrderEvents.toStatus, at: t.qrOrderEvents.createdAt })
    .from(t.qrOrderEvents)
    .where(
      and(
        inArray(t.qrOrderEvents.orderId, liveIds),
        isNull(t.qrOrderEvents.partNo),
        inArray(t.qrOrderEvents.toStatus, ["placed", "accepted", "preparing", "served"]),
      ),
    )
    .orderBy(t.qrOrderEvents.createdAt);
  const times = new Map<string, Partial<Record<string, number>>>();
  for (const e of events) {
    const m = times.get(e.orderId) ?? {};
    // Older orders went through "accepted" first.
    m[e.toStatus === "accepted" ? "preparing" : e.toStatus] ??= e.at.getTime();
    times.set(e.orderId, m);
  }
  const accept: number[] = [];
  const deliver: number[] = [];
  for (const m of times.values()) {
    if (m.placed && m.preparing) accept.push((m.preparing - m.placed) / 60_000);
    if (m.placed && m.served) deliver.push((m.served - m.placed) / 60_000);
  }
  const slowest = (list: number[]) => (list.length ? Math.round(Math.max(...list)) : null);
  report.prep = {
    acceptMedian: median(accept),
    acceptMax: slowest(accept),
    deliverMedian: median(deliver),
    deliverMax: slowest(deliver),
    count: deliver.length,
  };
  return report;
}
