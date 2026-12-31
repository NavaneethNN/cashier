import "server-only";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, like, lt, notExists, or, sql } from "drizzle-orm";
import { db } from "@kg/db";
import type { DataTables } from "@kg/db/schema";
import { dataTables } from "@kg/core/test-mode";
import { collected, fulfil, ORDER_WITHIN_MINUTES, type Settled, settledAs } from "./online-payments";
import { loadPaymentKeys } from "./payment-keys";
import { orderPayments, paidAt, type RazorpayKeys, sameKind } from "./razorpay";
import { BOTH_TABLES } from "./test-pass";

/*
 * Payments whose order never arrived: the guest's browser closed and the webhook didn't come (or
 * isn't set up). Razorpay is asked about each unfinished checkout. One paid in the last 15 minutes
 * gets its order; one found later becomes cash to give back (./refunds.ts). Runs behind the staff
 * screens and guests' checkouts, and on a schedule (apps/cashier, /api/cron/qr-payments).
 */

type Row = { id: string; razorpayOrderId: string | null; razorpayPaymentId: string | null; amountPaise: number; status: string; paidAt: Date | null };

/** Makes the order, or puts the money down to give back, if the payment went through. */
async function settle(t: DataTables, keys: RazorpayKeys, row: Row, guestIsHere = false): Promise<Settled | null> {
  if (row.status === "paid" && row.razorpayPaymentId) {
    // Without an order: saving it failed at the time.
    const settled = (await settledAs(t, row)) ?? (await fulfil(t, row.id, { id: row.razorpayPaymentId, at: row.paidAt }, guestIsHere));
    const others = row.razorpayOrderId
      ? (await orderPayments(keys, row.razorpayOrderId)).filter((p) => p.status === "captured" && p.id !== row.razorpayPaymentId)
      : [];
    for (const p of others) await fulfil(t, row.id, { id: p.id, at: paidAt(p) }, false);
    return settled;
  }
  if (row.status !== "created" || !row.razorpayOrderId) return null;
  let settled: Settled | null = null;
  for (const p of await orderPayments(keys, row.razorpayOrderId)) {
    // Money only set aside is collected while it can still make an order. Later it is left: it goes back to the guest by itself.
    const recent = Date.now() - (paidAt(p) ?? new Date()).getTime() < ORDER_WITHIN_MINUTES * 60_000;
    const payment = p.status === "captured" || recent || guestIsHere ? await collected(keys, p, row) : null;
    // A second one for the same checkout is put down to give back by fulfil.
    if (payment) settled = await fulfil(t, row.id, { id: payment.id, at: paidAt(payment) }, guestIsHere);
  }
  return settled;
}

const columns = (t: DataTables) => ({
  id: t.qrOnlinePayments.id,
  razorpayOrderId: t.qrOnlinePayments.razorpayOrderId,
  razorpayPaymentId: t.qrOnlinePayments.razorpayPaymentId,
  amountPaise: t.qrOnlinePayments.amountPaise,
  status: t.qrOnlinePayments.status,
  paidAt: t.qrOnlinePayments.paidAt,
});

/** Started, not known to be paid. Looked for during 3 days: a bank can take that long to report. */
const unconfirmed = (t: DataTables) =>
  and(
    eq(t.qrOnlinePayments.status, "created"),
    isNotNull(t.qrOnlinePayments.razorpayOrderId),
    lt(t.qrOnlinePayments.createdAt, sql`now() - interval '2 minutes'`),
    gt(t.qrOnlinePayments.createdAt, sql`now() - interval '3 days'`),
  );
/** Paid, with neither an order nor money put down to give back. */
const unsettled = (t: DataTables) =>
  and(
    eq(t.qrOnlinePayments.status, "paid"),
    isNull(t.qrOnlinePayments.orderId),
    lt(t.qrOnlinePayments.paidAt, sql`now() - interval '1 minute'`),
    notExists(
      db
        .select({ id: t.qrRefunds.id })
        .from(t.qrRefunds)
        .where(and(eq(t.qrRefunds.onlinePaymentId, t.qrOnlinePayments.id), eq(t.qrRefunds.kind, "late"))),
    ),
  );

/** Paid half an hour ago or more: asked about once more, in case a slow first try was charged as well. */
const maybeTwice = (t: DataTables) =>
  and(
    eq(t.qrOnlinePayments.status, "paid"),
    isNotNull(t.qrOnlinePayments.razorpayOrderId),
    lt(t.qrOnlinePayments.paidAt, sql`now() - interval '30 minutes'`),
    gt(t.qrOnlinePayments.paidAt, sql`now() - interval '3 days'`),
    or(isNull(t.qrOnlinePayments.checkedAt), lt(t.qrOnlinePayments.checkedAt, sql`${t.qrOnlinePayments.paidAt} + interval '30 minutes'`)),
  );

/**
 * Checks up to `limit` checkouts, the ones never asked about first. Each is asked about again after
 * a quarter of its age (3 minutes at least), so new ones come first and abandoned ones cost little.
 * Returns how many were checked.
 */
export async function findLostPayments(t: DataTables, limit = 10): Promise<number> {
  const keys = await loadPaymentKeys();
  if (!keys) return 0;
  const p = t.qrOnlinePayments;
  // Razorpay's test and live payments are apart: each is found only with its own kind of key.
  const findable = like(p.keyId, `${keys.keyId.slice(0, "rzp_live_".length)}%`);
  const due = or(isNull(p.checkedAt), lt(p.checkedAt, sql`now() - greatest(interval '3 minutes', (now() - ${p.createdAt}) / 4)`));
  const claimed = await db
    .update(p)
    .set({ checkedAt: new Date() })
    .where(
      inArray(
        p.id,
        db
          .select({ id: p.id })
          .from(p)
          .where(and(findable, or(and(or(unconfirmed(t), unsettled(t)), due), maybeTwice(t))))
          .orderBy(sql`${p.checkedAt} asc nulls first`, desc(p.createdAt))
          .limit(limit)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning(columns(t));
  await Promise.all(
    claimed.map((row) =>
      settle(t, keys, row).catch(async (error) => {
        console.error("[qr] payment check failed", row.id, describe(error));
        // A paid checkout's second look (maybeTwice) runs only while checkedAt is unset or early, so a
        // failed look would never be tried again: clear it so the next run asks once more.
        if (row.status === "paid")
          await db
            .update(p)
            .set({ checkedAt: null })
            .where(eq(p.id, row.id))
            .catch(() => {});
      }),
    ),
  );
  return claimed.length;
}

/**
 * What went wrong, for the logs: the error's name, its first line (a failed query's SQL without its
 * values, or Razorpay's status) and its cause's name or code. Never guest details or keys.
 */
export function describe(error: unknown): string {
  if (!(error instanceof Error)) return "";
  const first = error.message.split("\n")[0]?.slice(0, 200) ?? "";
  const cause = error.cause as { name?: string; code?: string } | undefined;
  return [error.name, first, cause?.code ?? cause?.name].filter(Boolean).join(" | ");
}

let lastRun = 0;

/** The check on the real and the test orders, at most once a minute on each server. Never throws. */
export async function paymentUpkeep(): Promise<void> {
  if (Date.now() - lastRun < 60_000) return;
  lastRun = Date.now();
  for (const t of BOTH_TABLES) {
    try {
      await findLostPayments(t);
    } catch (error) {
      console.error("[qr] payment upkeep failed", describe(error));
    }
  }
}

/** The scheduled check: every checkout that is due, for up to `budgetMs`. Throws when it can't run, so the schedule shows it as failed. */
export async function checkAllPayments(budgetMs = 45_000): Promise<number> {
  const until = Date.now() + budgetMs;
  let checked = 0;
  for (const t of BOTH_TABLES) {
    for (let n = 1; n > 0 && Date.now() < until;) checked += n = await findLostPayments(t, 25);
  }
  return checked;
}

/**
 * The guest's own check, with the key of the checkout on their phone: what became of it. Asks
 * Razorpay at most every `everySeconds`.
 */
export async function findGuestPayment(idempotencyKey: string, everySeconds = 10): Promise<Settled | null> {
  if (!/^[\w-]{8,64}$/.test(idempotencyKey)) return null;
  for (const t of BOTH_TABLES) {
    const p = t.qrOnlinePayments;
    const [row] = await db
      .select({ ...columns(t), keyId: p.keyId })
      .from(p)
      .where(and(eq(p.idempotencyKey, idempotencyKey), gt(p.createdAt, sql`now() - interval '3 days'`)));
    if (!row) continue;
    if (row.status !== "created") {
      const known = await settledAs(t, row);
      if (known) return known;
    }
    const keys = await loadPaymentKeys();
    // Opened with test keys before live ones were saved (or the other way round): Razorpay can't find it any more.
    if (!keys || !sameKind(row.keyId, keys.keyId)) return null;
    const [claimed] = await db
      .update(p)
      .set({ checkedAt: new Date() })
      .where(and(eq(p.id, row.id), or(isNull(p.checkedAt), lt(p.checkedAt, sql`now() - make_interval(secs => ${everySeconds})`))))
      .returning(columns(t));
    // Coming back to the page isn't the same as waiting for the order: a payment of long ago is given back.
    return claimed ? settle(t, keys, claimed) : null;
  }
  return null;
}

export type UnsettledPayment = {
  id: string;
  razorpayPaymentId: string | null;
  amountPaise: number;
  paidAt: Date | null;
  guestName: string | null;
  where: string;
};

/** Admin → Payments: money taken with neither an order nor cash put down to give back. Normally none; checked again by themselves. */
export async function getUnsettledPayments(): Promise<UnsettledPayment[]> {
  const t = await dataTables();
  const p = t.qrOnlinePayments;
  const rows = await db
    .select({ id: p.id, razorpayPaymentId: p.razorpayPaymentId, amountPaise: p.amountPaise, paidAt: p.paidAt, request: p.request })
    .from(p)
    .where(unsettled(t))
    .orderBy(asc(p.paidAt))
    .limit(100);
  return rows.map(({ request, ...r }) => {
    const c = request as { screenName?: string; seat?: string | null; guestName?: string };
    return { ...r, guestName: c.guestName ?? null, where: [c.screenName, c.seat && `Seat ${c.seat}`].filter(Boolean).join(" · ") };
  });
}

/** Checkouts started in the last 3 days that aren't known to be paid, and when Razorpay was last asked about one. */
export async function getOpenCheckouts(): Promise<{ count: number; checkedAt: Date | null }> {
  const t = await dataTables();
  const [row] = await db
    .select({ count: sql<number>`count(*)::int`, checkedAt: sql<string | null>`max(${t.qrOnlinePayments.checkedAt})` })
    .from(t.qrOnlinePayments)
    .where(unconfirmed(t));
  return { count: row?.count ?? 0, checkedAt: row?.checkedAt ? new Date(row.checkedAt) : null };
}
