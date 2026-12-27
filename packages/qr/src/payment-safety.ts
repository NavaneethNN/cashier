import "server-only";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@kg/db";
import { type DataTables, REAL_TABLES, TEST_TABLES } from "@kg/db/schema";
import { dataTables } from "@kg/core/test-mode";
import { retryExtraRefunds } from "./extra-payments";
import { fulfil, type Placed } from "./orders";
import { loadPaymentKeys } from "./payment-keys";
import { orderPayments, type RazorpayKeys } from "./razorpay";

/*
 * Online payments whose order never arrived: the guest's browser closed and the webhook didn't
 * come (or isn't set up). Razorpay is asked about each unconfirmed checkout, and a paid one gets its
 * order. Runs behind the staff screens' own checks (/api/qr/live), so it needs no scheduler.
 */

type Row = { id: string; razorpayOrderId: string | null; razorpayPaymentId: string | null; amountPaise: number; status: string };

/** Creates the order if the payment went through. */
async function settle(t: DataTables, keys: RazorpayKeys, row: Row): Promise<Placed | null> {
  // Paid, but saving the order failed at the time.
  if (row.status === "paid" && row.razorpayPaymentId) return fulfil(t, row.id, row.razorpayPaymentId);
  if (row.status !== "created" || !row.razorpayOrderId) return null;
  const captured = (await orderPayments(keys, row.razorpayOrderId)).filter((p) => p.status === "captured" && p.amount === row.amountPaise);
  let placed: Placed | null = null;
  // Any second one is refunded by fulfil.
  for (const p of captured) placed = await fulfil(t, row.id, p.id);
  return placed;
}

const columns = (t: DataTables) => ({
  id: t.qrOnlinePayments.id,
  razorpayOrderId: t.qrOnlinePayments.razorpayOrderId,
  razorpayPaymentId: t.qrOnlinePayments.razorpayPaymentId,
  amountPaise: t.qrOnlinePayments.amountPaise,
  status: t.qrOnlinePayments.status,
});

/** Checks up to 5 checkouts from the last 2 hours, each at most every 5 minutes. Returns how many orders it made. */
export async function findLostPayments(t: DataTables): Promise<number> {
  const keys = await loadPaymentKeys();
  if (!keys) return 0;
  const p = t.qrOnlinePayments;
  const unconfirmed = and(eq(p.status, "created"), isNotNull(p.razorpayOrderId), lt(p.createdAt, sql`now() - interval '2 minutes'`), gt(p.createdAt, sql`now() - interval '2 hours'`));
  const orderMissing = and(eq(p.status, "paid"), isNull(p.orderId), lt(p.paidAt, sql`now() - interval '1 minute'`), gt(p.paidAt, sql`now() - interval '1 day'`));
  const claimed = await db
    .update(p)
    .set({ checkedAt: new Date() })
    .where(
      inArray(
        p.id,
        db
          .select({ id: p.id })
          .from(p)
          .where(and(or(unconfirmed, orderMissing), or(isNull(p.checkedAt), lt(p.checkedAt, sql`now() - interval '5 minutes'`))))
          .orderBy(p.createdAt)
          .limit(5)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning(columns(t));
  let found = 0;
  for (const row of claimed) {
    try {
      if (await settle(t, keys, row)) found++;
    } catch (error) {
      console.error("[qr] payment check failed", row.id, error instanceof Error ? error.name : "");
    }
  }
  return found;
}

let lastRun = 0;

/** Both checks, on the real and the test orders, at most once a minute on each server. Never throws. */
export async function paymentUpkeep(): Promise<void> {
  if (Date.now() - lastRun < 60_000) return;
  lastRun = Date.now();
  for (const t of [REAL_TABLES, TEST_TABLES]) {
    try {
      await findLostPayments(t);
      await retryExtraRefunds(t);
    } catch (error) {
      console.error("[qr] payment upkeep failed", error);
    }
  }
}

/**
 * The guest's own check, with the key of the checkout on their phone: whether it was paid after
 * all. Asks Razorpay at most every 10 seconds.
 */
export async function findGuestPayment(idempotencyKey: string): Promise<Placed | null> {
  if (!/^[\w-]{8,64}$/.test(idempotencyKey)) return null;
  const [t, keys] = await Promise.all([dataTables(), loadPaymentKeys()]);
  const p = t.qrOnlinePayments;
  if (!keys) return null;
  const [row] = await db
    .update(p)
    .set({ checkedAt: new Date() })
    .where(and(eq(p.idempotencyKey, idempotencyKey), gt(p.createdAt, sql`now() - interval '1 day'`), or(isNull(p.checkedAt), lt(p.checkedAt, sql`now() - interval '10 seconds'`))))
    .returning(columns(t));
  return row ? settle(t, keys, row) : null;
}

export type ExtraPaymentView = { razorpayPaymentId: string; amountPaise: number; status: "refunding" | "refunded" | "failed"; error: string | null; createdAt: Date; orderNumber: number | null };

/** Admin → Payments: guests charged twice lately, and where the refund stands. */
export async function getExtraPayments(): Promise<ExtraPaymentView[]> {
  const t = await dataTables();
  const rows = await db
    .select({
      razorpayPaymentId: t.qrExtraPayments.razorpayPaymentId,
      amountPaise: t.qrExtraPayments.amountPaise,
      status: t.qrExtraPayments.status,
      error: t.qrExtraPayments.error,
      createdAt: t.qrExtraPayments.createdAt,
      orderNumber: t.qrOrders.number,
    })
    .from(t.qrExtraPayments)
    .innerJoin(t.qrOnlinePayments, eq(t.qrOnlinePayments.id, t.qrExtraPayments.onlinePaymentId))
    .leftJoin(t.qrOrders, eq(t.qrOrders.id, t.qrOnlinePayments.orderId))
    .orderBy(desc(t.qrExtraPayments.createdAt))
    .limit(20);
  return rows.map((r) => ({ ...r, status: r.status as ExtraPaymentView["status"] }));
}
