import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@kg/db";
import type { DataTables } from "@kg/db/schema";
import { UserError } from "@kg/core/action";
import { BUSINESS_DAY_START_HOUR } from "@kg/core/dates";
import { dataTables } from "@kg/core/test-mode";
import { QrInputError } from "./errors";
import { type Checked, insertOrder, orderByKey, type Placed, PaymentTooLate } from "./orders";
import { loadPaymentKeys } from "./payment-keys";
import { reportRefused } from "./payment-refused";
import {
  capturePayment,
  fetchPayment,
  paidAt,
  paysFor,
  type RazorpayKeys,
  type RazorpayPayment,
  sameKind,
  verifyPaymentSignature,
  verifyWebhookSignature,
} from "./razorpay";
import { addPaymentRefund } from "./refunds";
import { BOTH_TABLES } from "./test-pass";

/*
 * Paying with Razorpay, the only way to pay for a QR order. A checkout is checked and priced
 * (./checkout.ts), the guest pays, and only then is the order made: by the browser's signed
 * callback, Razorpay's webhook, or the app asking Razorpay (./payment-safety.ts), whichever comes
 * first. None of them is believed by itself: every payment is looked up at Razorpay (`collected`).
 */

/** A payment found longer than this after it was made gets no order: the guest may have left. The cash goes back instead. */
export const ORDER_WITHIN_MINUTES = 15;

/** What became of a paid checkout. */
export type Settled = { kind: "order"; order: Placed } | { kind: "refund"; amountPaise: number };

export const LATE_TEXT = "Your payment reached us too late to make the order. Please collect your money back in cash at the counter.";

/**
 * A payment made longer than this after its checkout was opened gets no order either: the menu, the
 * prices and the show have moved on. Our page closes the payment window after 15 minutes.
 */
const PAY_WITHIN_MINUTES = 30;

/** What a paid checkout already became, or null while it has neither an order nor money to give back. */
export async function settledAs(t: DataTables, payment: { id: string }): Promise<Settled | null> {
  const [order, [late]] = await Promise.all([
    orderByKey(t, `pay-${payment.id}`),
    db
      .select({ amountPaise: t.qrRefunds.amountPaise })
      .from(t.qrRefunds)
      .where(and(eq(t.qrRefunds.onlinePaymentId, payment.id), eq(t.qrRefunds.kind, "late"))),
  ]);
  if (order) return { kind: "order", order };
  return late ? { kind: "refund", amountPaise: late.amountPaise } : null;
}

/**
 * A payment for a checkout went through: marks it paid and makes its order, even if ordering
 * closed or an item sold out since. Safe to run twice. A payment made more than 15 minutes ago
 * makes no order unless the guest is here (`guestIsHere`). One for a checkout that was open for too
 * long, or that the guest gave up for another one they also paid, and a second payment for the same
 * checkout never do. All of these become cash to give back, and the office is told.
 */
export async function fulfil(t: DataTables, rowId: string, paid: { id: string; at: Date | null }, guestIsHere: boolean): Promise<Settled> {
  const p = t.qrOnlinePayments;
  const [first] = await db
    .update(p)
    .set({ status: "paid", razorpayPaymentId: paid.id, paidAt: paid.at ?? new Date() })
    .where(and(eq(p.id, rowId), eq(p.status, "created")))
    .returning();
  const payment = first ?? (await db.select().from(p).where(eq(p.id, rowId)))[0];
  if (!payment?.razorpayPaymentId) throw new Error(`Online payment ${rowId} missing.`);
  if (payment.razorpayPaymentId !== paid.id)
    await addPaymentRefund(t, "double", { amountPaise: payment.amountPaise, onlinePaymentId: payment.id, razorpayPaymentId: paid.id });

  // The first news of a payment: nothing was made of it before.
  const before = first ? null : await settledAs(t, payment);
  if (before) return before;
  const at = (payment.paidAt ?? new Date()).getTime();
  const late = Date.now() - at > ORDER_WITHIN_MINUTES * 60_000;
  const stale = at - payment.createdAt.getTime() > PAY_WITHIN_MINUTES * 60_000;
  if ((late && !guestIsHere) || stale || (await replaced(t, payment.request as Checked))) {
    await addPaymentRefund(t, "late", { amountPaise: payment.amountPaise, onlinePaymentId: payment.id, razorpayPaymentId: payment.razorpayPaymentId });
    // The order may have been made in the meantime.
    return (await settledAs(t, payment)) ?? { kind: "refund", amountPaise: payment.amountPaise };
  }
  try {
    return { kind: "order", order: await insertOrder(t, payment.request as Checked, payment) };
  } catch (error) {
    if (error instanceof PaymentTooLate) return { kind: "refund", amountPaise: payment.amountPaise };
    throw error;
  }
}

/** Whether the guest gave this checkout up for another one, and that one has its order. */
async function replaced(t: DataTables, { replacedBy }: Checked): Promise<boolean> {
  if (!replacedBy) return false;
  const [other] = await db.select({ orderId: t.qrOnlinePayments.orderId }).from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.id, replacedBy));
  return !!other?.orderId;
}

type Checkout = { razorpayOrderId: string | null; amountPaise: number };

/**
 * Makes sure Razorpay has collected a payment, collecting it when the bank only set it aside.
 * `payment` is Razorpay's own answer, never what a browser or webhook sent. Null when it isn't (or
 * can't be) collected, or isn't for this checkout, in full.
 */
export async function collected(keys: RazorpayKeys, payment: RazorpayPayment, checkout: Checkout): Promise<RazorpayPayment | null> {
  if (!paysFor(payment, checkout)) return null;
  if (payment.status === "captured") return payment;
  if (payment.status !== "authorized") return null;
  try {
    const done = await capturePayment(keys, payment.id, checkout.amountPaise);
    return done.status === "captured" ? done : null;
  } catch (error) {
    if (!(error instanceof QrInputError)) throw error;
    // Collected by Razorpay itself in the meantime, or no longer possible.
    const now = await fetchPayment(keys, payment.id);
    return now.status === "captured" ? now : null;
  }
}

/** The checkout a Razorpay order was opened for, and the tables it is in. */
async function checkoutOf(razorpayOrderId: string) {
  const found = await Promise.all(
    BOTH_TABLES.map(async (t) => {
      const p = t.qrOnlinePayments;
      const [row] = await db
        .select({ id: p.id, amountPaise: p.amountPaise, razorpayOrderId: p.razorpayOrderId, keyId: p.keyId })
        .from(p)
        .where(eq(p.razorpayOrderId, razorpayOrderId));
      return row && { t, row };
    }),
  );
  return found.find((x) => x !== undefined);
}

/** The browser's signed callback after Checkout succeeds. The guest is there, so the order is made whatever the time. */
export async function confirmOnlinePayment(input: { razorpayOrderId: string; razorpayPaymentId: string; signature: string }): Promise<Settled> {
  const refuse = (why: string) => {
    reportRefused(why, { razorpayOrderId: input.razorpayOrderId, paymentId: input.razorpayPaymentId });
    return new UserError("We couldn't confirm the payment. If money left your account, show this screen at the counter.");
  };
  const [keys, checkout] = await Promise.all([loadPaymentKeys(), checkoutOf(input.razorpayOrderId)]);
  if (!keys || !verifyPaymentSignature(keys.keySecret, input.razorpayOrderId, input.razorpayPaymentId, input.signature)) throw refuse("Wrong signature");
  if (!checkout) throw refuse("No such checkout");
  if (!sameKind(checkout.row.keyId, keys.keyId)) throw refuse("Opened with other Razorpay keys (test or live) than the ones saved now");
  const payment = await collected(keys, await fetchPayment(keys, input.razorpayPaymentId), checkout.row);
  if (!payment) throw refuse("Razorpay hasn't collected this payment for this order");
  return fulfil(checkout.t, checkout.row.id, { id: payment.id, at: paidAt(payment) }, true);
}

/**
 * Razorpay's webhook (payment.captured / order.paid): makes the order if the guest's browser
 * never came back. Optional: with no webhook secret saved, every call is refused. The call only says
 * which payment to look at; Razorpay is asked about it, so a leaked webhook secret makes no orders.
 * Returns false for events it doesn't act on; throws on a bad signature, and when Razorpay doesn't
 * (yet) say the payment is collected, so that a real call is sent again.
 */
export async function handleRazorpayWebhook(rawBody: string, signature: string): Promise<boolean> {
  const keys = await loadPaymentKeys();
  if (!keys?.webhookSecret || !verifyWebhookSignature(keys.webhookSecret, rawBody, signature)) {
    reportRefused("Webhook with a wrong signature");
    throw new UserError("Bad signature.");
  }
  const event = JSON.parse(rawBody) as { event?: string; payload?: { payment?: { entity?: Partial<RazorpayPayment> } } };
  if (event.event !== "payment.captured" && event.event !== "order.paid") return false;
  const entity = event.payload?.payment?.entity;
  if (!entity?.id || !entity.order_id) return false;
  const checkout = await checkoutOf(entity.order_id);
  // Another payment of this Razorpay account.
  if (!checkout) return false;
  const about = { razorpayOrderId: entity.order_id, paymentId: entity.id };
  const refuse = (why: string) => {
    reportRefused(why, about);
    return new Error(`QR payment ${checkout.row.id}: ${why}.`);
  };
  if (!sameKind(checkout.row.keyId, keys.keyId)) throw refuse("Opened with other Razorpay keys (test or live) than the ones saved now");
  const payment = await collected(keys, await fetchPayment(keys, entity.id), checkout.row);
  if (!payment) throw refuse("Razorpay hasn't collected this payment for this order");
  await fulfil(checkout.t, checkout.row.id, { id: payment.id, at: paidAt(payment) }, false);
  return true;
}

export type OnlinePaymentView = {
  id: string;
  createdAt: Date;
  amountPaise: number;
  status: "created" | "paid" | "refunded";
  razorpayPaymentId: string | null;
  orderNumber: number | null;
};

/** Online payments of a business day (by their order's date, or when they were started). */
export async function getOnlinePayments(businessDate: string): Promise<OnlinePaymentView[]> {
  const t = await dataTables();
  const p = t.qrOnlinePayments;
  const rows = await db
    .select({
      id: p.id,
      createdAt: p.createdAt,
      amountPaise: p.amountPaise,
      status: p.status,
      razorpayPaymentId: p.razorpayPaymentId,
      orderNumber: t.qrOrders.number,
    })
    .from(p)
    .leftJoin(t.qrOrders, eq(t.qrOrders.id, p.orderId))
    .where(
      sql`coalesce(${t.qrOrders.businessDate}, (${p.createdAt} at time zone 'Asia/Kolkata' - make_interval(hours => ${BUSINESS_DAY_START_HOUR}))::date) = ${businessDate}`,
    )
    .orderBy(desc(p.createdAt))
    .limit(5000);
  return rows.map((r) => ({ ...r, status: r.status as OnlinePaymentView["status"] }));
}
