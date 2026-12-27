import "server-only";
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "@kg/db";
import type { DataTables } from "@kg/db/schema";
import { QrInputError } from "./errors";
import { loadPaymentKeys } from "./payment-keys";
import { refundRazorpayPayment } from "./razorpay";

/*
 * A guest charged twice for one checkout (they tried again while a slow UPI app was still
 * finishing the first payment). The second payment is refunded in full by itself and listed in
 * Admin → Payments. A refund that fails is tried again every 10 minutes.
 */

async function refund(t: DataTables, row: { razorpayPaymentId: string; amountPaise: number; onlinePaymentId: string }): Promise<void> {
  const set = (values: Partial<typeof t.qrExtraPayments.$inferInsert>) => db.update(t.qrExtraPayments).set(values).where(eq(t.qrExtraPayments.razorpayPaymentId, row.razorpayPaymentId));
  try {
    const keys = await loadPaymentKeys();
    if (!keys) throw new QrInputError("Razorpay isn't set up any more.");
    const done = await refundRazorpayPayment(keys, row.razorpayPaymentId, row.amountPaise, "Charged twice for one order");
    await set({ status: "refunded", refundId: done.id, error: null });
    await db.insert(t.auditLogs).values({
      userId: null,
      action: "QR_EXTRA_PAYMENT_REFUNDED",
      entityType: "qr_online_payment",
      entityId: row.onlinePaymentId,
      newValue: { paymentId: row.razorpayPaymentId, refundId: done.id, amountPaise: row.amountPaise },
    });
  } catch (error) {
    console.error("[qr] refund of a second payment failed", row.razorpayPaymentId, error instanceof Error ? error.name : "");
    await set({ status: "failed", error: (error instanceof QrInputError ? error.message : "Razorpay could not be reached.").slice(0, 200) });
  }
}

/** Records and refunds a second payment, once, however many times Razorpay reports it. */
export async function refundExtraPayment(t: DataTables, onlinePaymentId: string, razorpayPaymentId: string, amountPaise: number): Promise<void> {
  const [row] = await db.insert(t.qrExtraPayments).values({ razorpayPaymentId, onlinePaymentId, amountPaise }).onConflictDoNothing().returning();
  if (row) await refund(t, row);
}

/** Tries failed refunds again, and ones a stopped server left halfway. */
export async function retryExtraRefunds(t: DataTables): Promise<void> {
  const due = await db
    .update(t.qrExtraPayments)
    .set({ status: "refunding", triedAt: new Date() })
    .where(
      inArray(
        t.qrExtraPayments.razorpayPaymentId,
        db
          .select({ id: t.qrExtraPayments.razorpayPaymentId })
          .from(t.qrExtraPayments)
          .where(and(or(eq(t.qrExtraPayments.status, "failed"), eq(t.qrExtraPayments.status, "refunding")), lt(t.qrExtraPayments.triedAt, sql`now() - interval '10 minutes'`)))
          .limit(3)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
  for (const row of due) await refund(t, row);
}
