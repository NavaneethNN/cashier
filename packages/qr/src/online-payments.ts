import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db, withTransaction } from "@kg/db";
import type { DataTables } from "@kg/db/schema";
import { UserError } from "@kg/core/action";
import { BUSINESS_DAY_START_HOUR } from "@kg/core/dates";
import { dataTables } from "@kg/core/test-mode";
import { QrInputError } from "./errors";
import { type Checked, checkCheckout, checkDailyLimits, insertOrder, orderByKey, type Placed, PaymentTooLate, type PlaceInput } from "./orders";
import { loadPaymentKeys } from "./payment-keys";
import { getQrSetting } from "./qr-setting";
import {
  capturePayment,
  createRazorpayOrder,
  fetchPayment,
  paidAt,
  type RazorpayKeys,
  type RazorpayPayment,
  verifyPaymentSignature,
  verifyWebhookSignature,
} from "./razorpay";
import { addPaymentRefund } from "./refunds";
import { BOTH_TABLES, CLOSED_TEXT, guestAccess } from "./test-pass";

/*
 * Paying with Razorpay, the only way to pay for a QR order. A checkout is checked and priced, the
 * guest pays, and only then is the order made: by the browser's signed callback, Razorpay's
 * webhook, or the app asking Razorpay (./payment-safety.ts), whichever comes first.
 */

/** A payment found longer than this after it was made gets no order: the guest may have left. The cash goes back instead. */
export const ORDER_WITHIN_MINUTES = 15;

/** What became of a paid checkout. */
export type Settled = { kind: "order"; order: Placed } | { kind: "refund"; amountPaise: number };

export const LATE_TEXT = "Your payment reached us too late to make the order. Please collect your money back in cash at the counter.";

export type OnlineCheckout = Settled | { kind: "pay"; keyId: string; razorpayOrderId: string; amountPaise: number };

/** Saves a checkout about to be paid. Items with a daily limit are checked and held in one step, so two guests can't both take the last one. */
async function openCheckout(t: DataTables, input: PlaceInput, c: Awaited<ReturnType<typeof checkCheckout>>, keyId: string) {
  const row = { id: randomUUID(), idempotencyKey: input.idempotencyKey, amountPaise: c.checked.subtotalPaise, keyId, request: c.checked };
  const insert = (runner: Pick<typeof db, "insert">) => runner.insert(t.qrOnlinePayments).values(row).onConflictDoNothing().returning();
  if (c.limits.length === 0) return (await insert(db))[0];
  return withTransaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qr-daily-limits'))`);
    await checkDailyLimits(t, tx, c.limits, c.checked.lines, c.checked.device ?? null);
    return (await insert(tx as unknown as typeof db))[0];
  });
}

/**
 * Checks the checkout and opens a Razorpay payment for it. Idempotent per checkout key: a retry
 * gets the same Razorpay order, or the order once it is paid.
 */
export async function startOnlineCheckout(input: PlaceInput, testPass: string | null): Promise<OnlineCheckout> {
  const [setting, access] = await Promise.all([getQrSetting(), guestAccess(testPass)]);
  if ("closed" in access) throw new UserError(CLOSED_TEXT[access.closed]);
  const t = access.tables;
  const keys = setting.onlinePayments ? await loadPaymentKeys() : null;
  if (!keys) throw new UserError("Payment isn't available right now, so we can't take orders here. Please visit the counter.");
  const saved = () => db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.idempotencyKey, input.idempotencyKey));
  let [payment] = await saved();
  if (payment && payment.status !== "created") {
    return (await settledAs(t, payment)) ?? fulfil(t, payment.id, { id: payment.razorpayPaymentId!, at: payment.paidAt }, true);
  }
  payment ??= (await openCheckout(t, input, await checkCheckout(input, setting), keys.keyId)) ?? (await saved())[0];
  if (!payment) throw new Error("Online payment row missing.");
  if (!payment.razorpayOrderId) {
    let rzp: { id: string };
    try {
      rzp = await createRazorpayOrder(keys, payment.amountPaise, payment.id);
    } catch (e) {
      if (e instanceof QrInputError) throw new UserError("Payment isn't working right now. Please order at the counter.");
      throw e;
    }
    const [updated] = await db
      .update(t.qrOnlinePayments)
      .set({ razorpayOrderId: rzp.id })
      .where(and(eq(t.qrOnlinePayments.id, payment.id), isNull(t.qrOnlinePayments.razorpayOrderId)))
      .returning();
    // Two taps raced: keep whichever Razorpay order was saved first.
    payment = updated ?? (await saved())[0]!;
  }
  return { kind: "pay", keyId: keys.keyId, razorpayOrderId: payment.razorpayOrderId!, amountPaise: payment.amountPaise };
}

/** What a paid checkout already became, or null while it has neither an order nor money to give back. */
export async function settledAs(t: DataTables, payment: { id: string }): Promise<Settled | null> {
  const order = await orderByKey(t, `pay-${payment.id}`);
  if (order) return { kind: "order", order };
  const [late] = await db
    .select({ amountPaise: t.qrRefunds.amountPaise })
    .from(t.qrRefunds)
    .where(and(eq(t.qrRefunds.onlinePaymentId, payment.id), eq(t.qrRefunds.kind, "late")));
  return late ? { kind: "refund", amountPaise: late.amountPaise } : null;
}

/**
 * A payment for a checkout went through: marks it paid and makes its order, even if ordering
 * closed or an item sold out since. Safe to run twice. A payment made more than 15 minutes ago
 * makes no order unless the guest is here (`guestIsHere`), and a second payment for the same
 * checkout never does: both become cash to give back, and the office is told.
 */
export async function fulfil(t: DataTables, rowId: string, paid: { id: string; at: Date | null }, guestIsHere: boolean): Promise<Settled> {
  const p = t.qrOnlinePayments;
  await db
    .update(p)
    .set({ status: "paid", razorpayPaymentId: paid.id, paidAt: paid.at ?? new Date() })
    .where(and(eq(p.id, rowId), eq(p.status, "created")));
  const [payment] = await db.select().from(p).where(eq(p.id, rowId));
  if (!payment?.razorpayPaymentId) throw new Error(`Online payment ${rowId} missing.`);
  if (payment.razorpayPaymentId !== paid.id)
    await addPaymentRefund(t, "double", { amountPaise: payment.amountPaise, onlinePaymentId: payment.id, razorpayPaymentId: paid.id });

  const before = await settledAs(t, payment);
  if (before) return before;
  const late = Date.now() - (payment.paidAt ?? new Date()).getTime() > ORDER_WITHIN_MINUTES * 60_000;
  if (late && !guestIsHere) {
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

/**
 * Makes sure Razorpay has collected a payment, collecting it when the bank only set it aside.
 * Null when it isn't (or can't be) collected, or isn't for this checkout.
 */
export async function collected(keys: RazorpayKeys, payment: RazorpayPayment, amountPaise: number): Promise<RazorpayPayment | null> {
  if (payment.amount !== amountPaise) return null;
  if (payment.status === "captured") return payment;
  if (payment.status !== "authorized") return null;
  try {
    const done = await capturePayment(keys, payment.id, amountPaise);
    return done.status === "captured" ? done : null;
  } catch (error) {
    if (!(error instanceof QrInputError)) throw error;
    // Collected by Razorpay itself in the meantime, or no longer possible.
    const now = await fetchPayment(keys, payment.id);
    return now.status === "captured" ? now : null;
  }
}

/** The browser's signed callback after Checkout succeeds. The guest is there, so the order is made whatever the time. */
export async function confirmOnlinePayment(input: { razorpayOrderId: string; razorpayPaymentId: string; signature: string }): Promise<Settled> {
  const refuse = () => new UserError("We couldn't confirm the payment. If money left your account, show this screen at the counter.");
  const keys = await loadPaymentKeys();
  if (!keys || !verifyPaymentSignature(keys.keySecret, input.razorpayOrderId, input.razorpayPaymentId, input.signature)) throw refuse();
  for (const t of BOTH_TABLES) {
    const [row] = await db
      .select({ id: t.qrOnlinePayments.id, amountPaise: t.qrOnlinePayments.amountPaise })
      .from(t.qrOnlinePayments)
      .where(eq(t.qrOnlinePayments.razorpayOrderId, input.razorpayOrderId));
    if (!row) continue;
    const payment = await collected(keys, await fetchPayment(keys, input.razorpayPaymentId), row.amountPaise);
    if (!payment) throw refuse();
    return fulfil(t, row.id, { id: payment.id, at: paidAt(payment) }, true);
  }
  throw refuse();
}

/**
 * Razorpay's webhook (payment.captured / order.paid): makes the order if the guest's browser
 * never came back. Optional: with no webhook secret saved, every call is refused.
 * Returns false for events it doesn't act on; throws on a bad signature.
 */
export async function handleRazorpayWebhook(rawBody: string, signature: string): Promise<boolean> {
  const keys = await loadPaymentKeys();
  if (!keys?.webhookSecret || !verifyWebhookSignature(keys.webhookSecret, rawBody, signature)) throw new UserError("Bad signature.");
  const event = JSON.parse(rawBody) as { event?: string; payload?: { payment?: { entity?: Partial<RazorpayPayment> } } };
  if (event.event !== "payment.captured" && event.event !== "order.paid") return false;
  const entity = event.payload?.payment?.entity;
  if (!entity?.id || !entity.order_id) return false;
  for (const t of BOTH_TABLES) {
    const [payment] = await db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.razorpayOrderId, entity.order_id));
    if (!payment) continue;
    if (entity.amount !== payment.amountPaise) throw new Error(`QR payment ${payment.id}: paid ${entity.amount}, expected ${payment.amountPaise}.`);
    await fulfil(t, payment.id, { id: entity.id, at: paidAt(entity) }, false);
    return true;
  }
  return false;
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
