import "server-only";
import { and, desc, eq, gte, isNotNull, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { after } from "next/server";
import { db, withTransaction } from "@kg/db";
import { type DataTables, qrScreens, users } from "@kg/db/schema";
import { UserError } from "@kg/core/action";
import { formatRupees } from "@kg/core/cash";
import { dataTables } from "@kg/core/test-mode";
import { notifyOffice } from "./alerts";

/*
 * Money guests must get back. The app never refunds through Razorpay: it puts down what is due,
 * tells the office, and keeps it on the list until someone records that the cash was given.
 */

export const REFUND_KINDS = ["cancelled", "late", "double"] as const;
export type RefundKind = (typeof REFUND_KINDS)[number];

type Due = {
  amountPaise: number;
  orderId?: string | null;
  onlinePaymentId: string | null;
  razorpayPaymentId: string | null;
  reason?: string | null;
  createdBy?: string | null;
};

export const refundRow = (kind: RefundKind, due: Due) => ({ kind, ...due });

/** Tells the office's phones about cash to give back. */
export const alertRefundDue = (paise: number, why: string) =>
  notifyOffice({ title: `Give back ${formatRupees(paise)} in cash`, body: why, url: "/admin/orders", tag: "qr-refund" });

/**
 * Puts down a payment that makes no order: found too late, or a second one for the same checkout.
 * Once per payment, however often Razorpay reports it. False when it was already there, or (late)
 * when the order was made after all.
 */
export async function addPaymentRefund(
  t: DataTables,
  kind: "late" | "double",
  due: { amountPaise: number; onlinePaymentId: string; razorpayPaymentId: string },
): Promise<boolean> {
  const added = await withTransaction(async (tx) => {
    const [payment] = await tx
      .select({ orderId: t.qrOnlinePayments.orderId })
      .from(t.qrOnlinePayments)
      .where(eq(t.qrOnlinePayments.id, due.onlinePaymentId))
      .for("update");
    if (!payment || (kind === "late" && payment.orderId)) return false;
    const [row] = await tx
      .insert(t.qrRefunds)
      .values({ ...refundRow(kind, due), orderId: payment.orderId })
      .onConflictDoNothing()
      .returning({ id: t.qrRefunds.id });
    if (!row) return false;
    await tx.insert(t.auditLogs).values({
      userId: null,
      action: "QR_REFUND_DUE",
      entityType: "qr_order",
      entityId: payment.orderId,
      newValue: {
        why: kind === "late" ? "Payment found too late for its order" : "Paid twice for one order",
        amountPaise: due.amountPaise,
        paymentId: due.razorpayPaymentId,
      },
    });
    return true;
  });
  if (added) after(() => alertRefundDue(due.amountPaise, kind === "late" ? "A payment came too late to make its order" : "A guest paid twice for one order"));
  return added;
}

export type RefundView = {
  id: string;
  kind: RefundKind;
  amountPaise: number;
  reason: string | null;
  createdAt: Date;
  createdByName: string | null;
  razorpayPaymentId: string | null;
  orderNumber: number | null;
  businessDate: string | null;
  screenName: string | null;
  seat: string | null;
  guestName: string | null;
  guestPhone: string | null;
  givenAt: Date | null;
  givenByName: string | null;
  givenNote: string | null;
};

const madeBy = alias(users, "refund_made_by");
const gaveIt = alias(users, "refund_given_by");

/** Open: what is still to be given, oldest first. Otherwise what was given since `since`, newest first. */
async function loadRefunds(filter: { open: true } | { givenSince: Date }): Promise<RefundView[]> {
  const t = await dataTables();
  const r = t.qrRefunds;
  const rows = await db
    .select({
      id: r.id,
      kind: r.kind,
      amountPaise: r.amountPaise,
      reason: r.reason,
      createdAt: r.createdAt,
      createdByName: madeBy.fullName,
      razorpayPaymentId: r.razorpayPaymentId,
      orderNumber: t.qrOrders.number,
      businessDate: t.qrOrders.businessDate,
      screenName: qrScreens.name,
      seat: t.qrOrders.seat,
      guestName: t.qrOrders.guestName,
      guestPhone: t.qrOrders.guestPhone,
      request: t.qrOnlinePayments.request,
      givenAt: r.givenAt,
      givenByName: gaveIt.fullName,
      givenNote: r.givenNote,
    })
    .from(r)
    .leftJoin(t.qrOrders, eq(t.qrOrders.id, r.orderId))
    .leftJoin(qrScreens, eq(qrScreens.id, t.qrOrders.screenId))
    .leftJoin(t.qrOnlinePayments, eq(t.qrOnlinePayments.id, r.onlinePaymentId))
    .leftJoin(madeBy, eq(madeBy.id, r.createdBy))
    .leftJoin(gaveIt, eq(gaveIt.id, r.givenBy))
    .where("open" in filter ? isNull(r.givenAt) : and(isNotNull(r.givenAt), gte(r.givenAt, filter.givenSince)))
    .orderBy("open" in filter ? r.createdAt : desc(r.givenAt))
    .limit(500);
  return rows.map(({ request, ...x }) => {
    // Without an order, who paid is only in the checkout they paid for.
    const c = (request ?? {}) as { screenName?: string; seat?: string | null; guestName?: string; guestPhone?: string | null };
    return {
      ...x,
      kind: x.kind as RefundKind,
      screenName: x.screenName ?? c.screenName ?? null,
      seat: x.seat ?? c.seat ?? null,
      guestName: x.guestName ?? c.guestName ?? null,
      guestPhone: x.guestPhone ?? c.guestPhone ?? null,
    };
  });
}

export const getRefundsDue = () => loadRefunds({ open: true });
export const getRefundsGiven = (days = 7) => loadRefunds({ givenSince: new Date(Date.now() - days * 86_400_000) });

export async function countRefundsDue(): Promise<number> {
  const { qrRefunds } = await dataTables();
  return db.$count(qrRefunds, isNull(qrRefunds.givenAt));
}

/** Someone in the office gave the guest the cash. Audited; once. */
export async function giveRefund(id: string, userId: string, note: string | null): Promise<number> {
  const t = await dataTables();
  return withTransaction(async (tx) => {
    const [row] = await tx
      .update(t.qrRefunds)
      .set({ givenAt: new Date(), givenBy: userId, givenNote: note })
      .where(and(eq(t.qrRefunds.id, id), isNull(t.qrRefunds.givenAt)))
      .returning({ amountPaise: t.qrRefunds.amountPaise, orderId: t.qrRefunds.orderId });
    if (!row) throw new UserError("This money was already recorded as given. The page now shows it as it is.");
    // The guest's own page says whether they still have cash to collect.
    if (row.orderId) await tx.update(t.qrOrders).set({ updatedAt: new Date() }).where(eq(t.qrOrders.id, row.orderId));
    await tx.insert(t.auditLogs).values({
      userId,
      action: "QR_REFUND_GIVEN",
      entityType: "qr_order",
      entityId: row.orderId,
      newValue: { amountPaise: row.amountPaise, ...(note && { note }) },
    });
    return row.amountPaise;
  });
}
