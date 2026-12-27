import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@kg/db";
import { products, qrMenuItemProducts, qrMenuItemSizes, qrScreens, sections, users } from "@kg/db/schema";
import { dataTables } from "@kg/core/test-mode";
import type { Delivery } from "./seats";
import { itemLabel } from "./pricing";
import type { PaidVia } from "./order-status";

/*
 * The day's QR sales (Admin → QR sales and its Excel export): totals, items, the stock products
 * the items use (through the menu's product links), payment methods, screens, delivery choices,
 * hours, and how long orders took. Cancelled orders are counted apart and left out of sales.
 */

export type Count = { label: string; orders: number; paise: number };
export type QrDayReport = {
  businessDate: string;
  orders: number;
  cancelled: number;
  salesPaise: number;
  paidPaise: number;
  unpaidPaise: number;
  refundedPaise: number;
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
  /** Counter payments by the person who took them (their cash, card and UPI). */
  takenBy: { name: string; method: PaidVia; orders: number; paise: number }[];
  /** Minutes from placed to ready, and ready to served (median / slowest), over finished orders. */
  prep: { readyMedian: number | null; readyMax: number | null; serveMedian: number | null; serveMax: number | null; count: number };
};

const METHOD_LABEL: Record<string, string> = { cash: "Cash at counter", card: "Card at counter", upi: "UPI at counter", online: "Paid online", unpaid: "Not paid" };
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
  const refunded = sql<number>`coalesce((select ${t.qrOnlinePayments.refundedPaise} from ${t.qrOnlinePayments} where ${t.qrOnlinePayments.orderId} = ${t.qrOrders.id} limit 1), 0)`.mapWith(Number);
  const orders = await db
    .select({
      id: t.qrOrders.id,
      status: t.qrOrders.status,
      delivery: t.qrOrders.delivery,
      screen: qrScreens.name,
      subtotalPaise: t.qrOrders.subtotalPaise,
      paidAt: t.qrOrders.paidAt,
      paymentMethod: t.qrOrders.paymentMethod,
      paidBy: users.fullName,
      createdAt: t.qrOrders.createdAt,
      refunded,
    })
    .from(t.qrOrders)
    .innerJoin(qrScreens, eq(qrScreens.id, t.qrOrders.screenId))
    .leftJoin(users, eq(users.id, t.qrOrders.paidBy))
    .where(eq(t.qrOrders.businessDate, businessDate))
    .orderBy(asc(t.qrOrders.number));

  const live = orders.filter((o) => o.status !== "cancelled");
  const liveIds = live.map((o) => o.id);
  const report: QrDayReport = {
    businessDate,
    orders: live.length,
    cancelled: orders.length - live.length,
    salesPaise: live.reduce((s, o) => s + o.subtotalPaise, 0),
    paidPaise: live.filter((o) => o.paidAt).reduce((s, o) => s + o.subtotalPaise, 0),
    unpaidPaise: live.filter((o) => !o.paidAt).reduce((s, o) => s + o.subtotalPaise, 0),
    refundedPaise: orders.reduce((s, o) => s + o.refunded, 0),
    open: live.filter((o) => o.status !== "served").length,
    items: [],
    products: [],
    unlinked: [],
    payments: [],
    screens: [],
    deliveries: [],
    hours: [],
    sections: [],
    takenBy: [],
    prep: { readyMedian: null, readyMax: null, serveMedian: null, serveMax: null, count: 0 },
  };
  if (live.length === 0) return report;

  const payments = new Map<string, Count>();
  const screens = new Map<string, Count>();
  const deliveries = new Map<string, Count>();
  const hours = new Map<string, Count>();
  const taken = new Map<string, QrDayReport["takenBy"][number]>();
  const hourOf = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: true });
  for (const o of live) {
    add(payments, METHOD_LABEL[o.paidAt ? (o.paymentMethod ?? "cash") : "unpaid"]!, o.subtotalPaise);
    add(screens, o.screen, o.subtotalPaise);
    add(deliveries, DELIVERY_LABELS[o.delivery as Delivery] ?? o.delivery, o.subtotalPaise);
    add(hours, hourOf.format(o.createdAt).toUpperCase(), o.subtotalPaise);
    if (o.paidAt && o.paymentMethod !== "online") {
      const key = `${o.paidBy ?? "?"}|${o.paymentMethod}`;
      const row = taken.get(key) ?? { name: o.paidBy ?? "Unknown", method: (o.paymentMethod ?? "cash") as PaidVia, orders: 0, paise: 0 };
      row.orders++;
      row.paise += o.subtotalPaise;
      taken.set(key, row);
    }
  }
  const byPaise = (a: Count, b: Count) => b.paise - a.paise;
  report.payments = [...payments.values()].sort(byPaise);
  report.screens = [...screens.values()].sort(byPaise);
  report.deliveries = [...deliveries.values()].sort(byPaise);
  report.hours = [...hours.values()];
  report.takenBy = [...taken.values()].sort((a, b) => a.name.localeCompare(b.name));

  const lines = await db
    .select({
      menuItemId: t.qrOrderItems.menuItemId,
      name: t.qrOrderItems.name,
      sizeName: t.qrOrderItems.sizeName,
      stockFactor: qrMenuItemSizes.stockFactor,
      quantity: sql<number>`sum(${t.qrOrderItems.quantity})::int`,
      paise: sql<number>`sum(${t.qrOrderItems.quantity} * ${t.qrOrderItems.pricePaise})::int`,
      section: sections.name,
    })
    .from(t.qrOrderItems)
    .leftJoin(sections, eq(sections.id, t.qrOrderItems.prepSectionId))
    .leftJoin(qrMenuItemSizes, eq(qrMenuItemSizes.id, t.qrOrderItems.sizeId))
    .where(inArray(t.qrOrderItems.orderId, liveIds))
    .groupBy(t.qrOrderItems.menuItemId, t.qrOrderItems.name, t.qrOrderItems.sizeName, qrMenuItemSizes.stockFactor, sections.name);
  const items = new Map<string, { menuItemId: string; name: string; quantity: number; paise: number }>();
  const secs = new Map<string, number>();
  const qtyByItem = new Map<string, number>();
  for (const l of lines) {
    // Each size is its own row.
    const key = `${l.menuItemId}|${l.sizeName ?? ""}`;
    const it = items.get(key) ?? { menuItemId: l.menuItemId, name: itemLabel(l.name, l.sizeName), quantity: 0, paise: 0 };
    it.quantity += l.quantity;
    it.paise += l.paise;
    items.set(key, it);
    // A large may use twice the stock of a regular.
    qtyByItem.set(l.menuItemId, (qtyByItem.get(l.menuItemId) ?? 0) + l.quantity * Number(l.stockFactor ?? 1));
    const s = l.section ?? "No section";
    secs.set(s, (secs.get(s) ?? 0) + l.quantity);
  }
  report.items = [...items.values()].map(({ name, quantity, paise }) => ({ name, quantity, paise })).sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
  report.sections = [...secs.entries()].map(([label, quantity]) => ({ label, quantity })).sort((a, b) => b.quantity - a.quantity);

  const links = await db
    .select({ menuItemId: qrMenuItemProducts.menuItemId, productId: products.id, name: products.productName, unit: products.unit, quantity: qrMenuItemProducts.quantity })
    .from(qrMenuItemProducts)
    .innerJoin(products, eq(products.id, qrMenuItemProducts.productId))
    .where(inArray(qrMenuItemProducts.menuItemId, [...qtyByItem.keys()]));
  const prods = new Map<string, { name: string; unit: string; quantity: number }>();
  for (const l of links) {
    const p = prods.get(l.productId) ?? { name: l.name, unit: l.unit, quantity: 0 };
    p.quantity = Math.round((p.quantity + Number(l.quantity) * (qtyByItem.get(l.menuItemId) ?? 0)) * 1000) / 1000;
    prods.set(l.productId, p);
  }
  report.products = [...prods.values()].sort((a, b) => a.name.localeCompare(b.name));
  const linked = new Set(links.map((l) => l.menuItemId));
  report.unlinked = [...items.values()].filter((it) => !linked.has(it.menuItemId)).map((it) => it.name);

  const events = await db
    .select({ orderId: t.qrOrderEvents.orderId, toStatus: t.qrOrderEvents.toStatus, at: t.qrOrderEvents.createdAt })
    .from(t.qrOrderEvents)
    .where(and(inArray(t.qrOrderEvents.orderId, liveIds), isNull(t.qrOrderEvents.partNo), inArray(t.qrOrderEvents.toStatus, ["placed", "ready", "served"])));
  const times = new Map<string, Partial<Record<string, number>>>();
  for (const e of events) {
    const m = times.get(e.orderId) ?? {};
    m[e.toStatus] = e.at.getTime();
    times.set(e.orderId, m);
  }
  const ready: number[] = [];
  const serve: number[] = [];
  for (const m of times.values()) {
    if (m.placed && m.ready) ready.push((m.ready - m.placed) / 60_000);
    if (m.ready && m.served) serve.push((m.served - m.ready) / 60_000);
  }
  report.prep = {
    readyMedian: median(ready),
    readyMax: ready.length ? Math.round(Math.max(...ready)) : null,
    serveMedian: median(serve),
    serveMax: serve.length ? Math.round(Math.max(...serve)) : null,
    count: ready.length,
  };
  return report;
}
