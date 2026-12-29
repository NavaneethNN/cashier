import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, withTransaction } from "@kg/db";
import type { DataTables } from "@kg/db/schema";
import { UserError } from "@kg/core/action";
import { QrInputError } from "./errors";
import { fulfil, type Settled, settledAs } from "./online-payments";
import { type Checked, checkCheckout, checkDailyLimits, type DailyLimit, HOLD_MINUTES, payablePaise, type PlaceInput, PRICE_CHANGED } from "./orders";
import { loadPaymentKeys } from "./payment-keys";
import { findGuestPayment } from "./payment-safety";
import { getQrSetting } from "./qr-setting";
import { createRazorpayOrder, type RazorpayKeys, sameKind } from "./razorpay";
import { BOTH_TABLES, CLOSED_TEXT, guestAccess } from "./test-pass";

/*
 * A guest taps Pay: their order is checked and priced here, and a Razorpay payment is opened for
 * exactly that amount. What happens once it is paid is in ./online-payments.ts.
 */

export type OnlineCheckout = Settled | { kind: "pay"; keyId: string; razorpayOrderId: string; amountPaise: number };

const byKey = async (t: DataTables, idempotencyKey: string) =>
  (await db.select().from(t.qrOnlinePayments).where(eq(t.qrOnlinePayments.idempotencyKey, idempotencyKey)))[0];

/** Saves a checkout about to be paid. Items with a daily limit are checked and held in one step, so two guests can't both take the last one. */
async function openCheckout(t: DataTables, row: typeof t.qrOnlinePayments.$inferInsert, checked: Checked, limits: DailyLimit[]): Promise<void> {
  const insert = (runner: Pick<typeof db, "insert">) => runner.insert(t.qrOnlinePayments).values(row).onConflictDoNothing();
  if (limits.length === 0) return void (await insert(db));
  await withTransaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qr-daily-limits'))`);
    await checkDailyLimits(t, tx, limits, checked.lines, checked.device ?? null);
    await insert(tx as unknown as typeof db);
  });
}

async function razorpayOrder(keys: RazorpayKeys, amountPaise: number, receipt: string): Promise<string> {
  try {
    return (await createRazorpayOrder(keys, amountPaise, receipt)).id;
  } catch (e) {
    if (e instanceof QrInputError) throw new UserError("Payment isn't working right now. Please order at the counter.");
    throw e;
  }
}

/** Seconds before Razorpay is asked again about the same checkout, when a guest taps Pay again. */
const ASK_AGAIN_SECONDS = 3;

/**
 * Checks the checkout and opens a Razorpay payment for it. Idempotent per checkout key: a retry
 * gets the same Razorpay order, or the order once it is paid. A guest whose earlier payment went
 * through without their phone hearing of it gets that order, instead of paying twice.
 */
export async function startOnlineCheckout(input: PlaceInput, testPass: string | null): Promise<OnlineCheckout> {
  const [setting, access, allKeys, saved] = await Promise.all([
    getQrSetting(),
    guestAccess(testPass),
    loadPaymentKeys(),
    Promise.all(BOTH_TABLES.map((x) => byKey(x, input.idempotencyKey))),
  ]);
  if ("closed" in access) throw new UserError(CLOSED_TEXT[access.closed]);
  const t = access.tables;
  const keys = setting.onlinePayments ? allKeys : null;
  if (!keys) throw new UserError("Payment isn't available right now, so we can't take orders here. Please visit the counter.");
  const toPay = (c: { razorpayOrderId: string | null; amountPaise: number }): OnlineCheckout => ({
    kind: "pay",
    keyId: keys.keyId,
    razorpayOrderId: c.razorpayOrderId!,
    amountPaise: c.amountPaise,
  });

  const before = saved[BOTH_TABLES.indexOf(t)];
  if (before && before.status !== "created")
    return (await settledAs(t, before)) ?? fulfil(t, before.id, { id: before.razorpayPaymentId!, at: before.paidAt }, true);
  const earlier = before ? input.idempotencyKey : input.previousKey;
  const settled = earlier ? await findGuestPayment(earlier, ASK_AGAIN_SECONDS) : null;
  if (settled) return settled;

  const p = t.qrOnlinePayments;
  let razorpayOrderId: string;
  if (before) {
    if (before.amountPaise !== input.totalPaise) throw new UserError(PRICE_CHANGED);
    if (Date.now() - before.createdAt.getTime() > HOLD_MINUTES * 60_000 || !sameKind(before.keyId, keys.keyId))
      throw new UserError("Your order was open for too long. Tap Pay again.");
    if (before.razorpayOrderId) return toPay(before);
    razorpayOrderId = await razorpayOrder(keys, before.amountPaise, before.id);
  } else {
    const { checked, limits } = await checkCheckout(t, input, setting);
    const row = { id: randomUUID(), idempotencyKey: input.idempotencyKey, amountPaise: payablePaise(checked), keyId: keys.keyId, request: checked };
    const opened = openCheckout(t, row, checked, limits);
    // A daily limit can still stop this checkout. Without one, Razorpay is asked at the same time: the guest waits once, not twice.
    if (limits.length > 0) await opened;
    [razorpayOrderId] = await Promise.all([razorpayOrder(keys, row.amountPaise, row.id), opened]);
    if (input.previousKey)
      await db
        .update(p)
        .set({ request: sql`${p.request} || ${JSON.stringify({ replacedBy: row.id })}::jsonb` })
        .where(and(eq(p.idempotencyKey, input.previousKey), eq(p.status, "created")));
  }
  const [updated] = await db
    .update(p)
    .set({ razorpayOrderId })
    .where(and(eq(p.idempotencyKey, input.idempotencyKey), isNull(p.razorpayOrderId)))
    .returning();
  // Two taps raced: keep whichever Razorpay order was saved first.
  const payment = updated ?? (await byKey(t, input.idempotencyKey));
  if (!payment?.razorpayOrderId) throw new Error("Online payment row missing.");
  return toPay(payment);
}
