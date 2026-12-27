"use server";

/* What guests can do. No sign-in: every input is checked, priced and rate limited in @kg/qr/orders. */

import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { confirmOnlinePayment, placeOrder, startOnlineCheckout } from "@kg/qr/orders";
import { findGuestPayment } from "@kg/qr/payment-safety";
import { DELIVERIES } from "@kg/qr/seats";

const placeSchema = z.object({
  token: z.string().max(40),
  showId: z.uuid("Invalid id").nullable(),
  delivery: z.enum(DELIVERIES),
  seat: z.string().max(8),
  guestName: z.string().max(80),
  guestPhone: z.string().max(20),
  notes: z.string().max(400),
  lines: z.array(z.object({ itemId: z.string().max(40), sizeId: z.string().max(40).nullish(), quantity: z.number(), notes: z.string().max(200).optional() })).max(30),
  idempotencyKey: z.string().max(64),
});
export type PlaceQrOrderInput = z.input<typeof placeSchema>;

/** A guest places an order from a screen's QR page. Returns where their tracker is. */
export async function placeQrOrder(input: PlaceQrOrderInput): Promise<ActionResult<{ path: string }>> {
  return runAction(async () => {
    const r = placeSchema.safeParse(input);
    if (!r.success) throw new UserError("Something in your order isn't right. Refresh the page and try again.");
    const order = await placeOrder(r.data);
    return { ok: true, data: { path: `/q/order/${order.id}?k=${order.guestKey}` } };
  });
}

export type OnlineStart = { kind: "order"; path: string } | { kind: "pay"; keyId: string; razorpayOrderId: string; amountPaise: number };

/** A guest chose to pay online: checks the order and opens a Razorpay payment (the order is made once paid). */
export async function startQrOnlineCheckout(input: PlaceQrOrderInput): Promise<ActionResult<OnlineStart>> {
  return runAction(async () => {
    const r = placeSchema.safeParse(input);
    if (!r.success) throw new UserError("Something in your order isn't right. Refresh the page and try again.");
    const start = await startOnlineCheckout(r.data);
    const data: OnlineStart =
      start.kind === "order" ? { kind: "order", path: `/q/order/${start.order.id}?k=${start.order.guestKey}` } : start;
    return { ok: true, data };
  });
}

/** The guest's page closed or lost its connection while paying: the order, if the payment went through after all. */
export async function findQrPayment(input: { idempotencyKey: string }): Promise<ActionResult<{ path: string } | null>> {
  return runAction(async () => {
    const r = z.object({ idempotencyKey: z.string().max(64) }).safeParse(input);
    const order = r.success ? await findGuestPayment(r.data.idempotencyKey) : null;
    return { ok: true, data: order && { path: `/q/order/${order.id}?k=${order.guestKey}` } };
  });
}

const confirmSchema = z.object({ razorpayOrderId: z.string().max(40), razorpayPaymentId: z.string().max(40), signature: z.string().max(128) });

/** Razorpay Checkout's signed result: confirms the payment and creates the order. */
export async function confirmQrOnlinePayment(input: z.input<typeof confirmSchema>): Promise<ActionResult<{ path: string }>> {
  return runAction(async () => {
    const r = confirmSchema.safeParse(input);
    if (!r.success) throw new UserError("We couldn't confirm the payment. If money left your account, show this screen at the counter.");
    const order = await confirmOnlinePayment(r.data);
    return { ok: true, data: { path: `/q/order/${order.id}?k=${order.guestKey}` } };
  });
}
