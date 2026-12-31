"use server";

/* What guests can do. No sign-in: every input is checked, priced and rate limited in @kg/qr/checkout, online-payments and orders. */

import { after } from "next/server";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { startOnlineCheckout } from "@kg/qr/checkout";
import { confirmOnlinePayment, type Settled } from "@kg/qr/online-payments";
import { findGuestPayment, paymentUpkeep } from "@kg/qr/payment-safety";
import { DELIVERIES } from "@kg/qr/seats";
import type { GuestSpendTarget } from "@kg/qr/spend-target";
import { askSpendTarget } from "@kg/qr/spend-target-ask";
import { trackerPath } from "@/lib/order-history";

const linesSchema = z
  .array(z.object({ itemId: z.string().max(40), sizeId: z.string().max(40).nullish(), quantity: z.number(), notes: z.string().max(200).optional() }))
  .max(30);

const placeSchema = z.object({
  token: z.string().max(40),
  showId: z.uuid("Invalid id").nullable(),
  delivery: z.enum(DELIVERIES),
  seat: z.string().max(8),
  guestName: z.string().max(80),
  guestPhone: z.string().max(20),
  notes: z.string().max(400),
  lines: linesSchema,
  /** What the guest's screen said they would pay: any other total is refused. */
  totalPaise: z.number().int().positive(),
  idempotencyKey: z.string().max(64),
  /** The checkout this phone opened before, if it doesn't know what became of it. */
  previousKey: z.string().max(64).nullable(),
  device: z.string().max(64).nullable(),
  /** The spend target the bill showed; `totalPaise` has its money off once the order reaches it. */
  spendTargetId: z.string().max(40).nullable().optional(),
  /** The staff's pass for a test order (packages/qr/src/test-pass.ts). */
  test: z.string().max(80).nullable(),
});
export type PlaceQrOrderInput = z.input<typeof placeSchema>;

/** Where a paid checkout ended: its order's page, or money the guest collects at the counter. */
export type Paid = { kind: "order"; path: string; id: string; key: string; number: number } | { kind: "refund"; amountPaise: number };
export type OnlineStart = Paid | { kind: "pay"; keyId: string; razorpayOrderId: string; amountPaise: number };

const asPaid = (s: Settled): Paid => {
  if (s.kind !== "order") return s;
  const { id, guestKey: key, number } = s.order;
  return { kind: "order", path: trackerPath({ id, key }), id, key, number };
};

/** Checks a guest's order and opens a Razorpay payment for it (the order is made once it is paid). */
export async function startQrOnlineCheckout(input: PlaceQrOrderInput): Promise<ActionResult<OnlineStart>> {
  return runAction(async () => {
    const r = placeSchema.safeParse(input);
    if (!r.success) throw new UserError("Something in your order isn't right. Refresh the page and try again.");
    const { test, ...order } = r.data;
    const start = await startOnlineCheckout(order, test);
    // Other guests' payments whose page closed are looked for behind this one.
    after(paymentUpkeep);
    return { ok: true, data: start.kind === "pay" ? start : asPaid(start) };
  });
}

const targetSchema = z.object({
  token: z.string().max(40),
  showId: z.uuid("Invalid id").nullable(),
  delivery: z.enum(DELIVERIES),
  seat: z.string().max(8),
  device: z.string().max(64).nullable(),
  lines: linesSchema,
  test: z.string().max(80).nullable(),
});

/** The guest's spend target, asked when their bill opens: the one they already have, or one for this cart. Null when there is none. */
export async function askQrSpendTarget(input: z.input<typeof targetSchema>): Promise<ActionResult<GuestSpendTarget | null>> {
  return runAction(async () => {
    const r = targetSchema.safeParse(input);
    if (!r.success) return { ok: true, data: null };
    const { test, ...ask } = r.data;
    return { ok: true, data: await askSpendTarget(ask, test) };
  });
}

/** The guest's page closed or lost its connection while paying: what became of it, if the payment went through after all. */
export async function findQrPayment(input: { idempotencyKey: string }): Promise<ActionResult<Paid | null>> {
  return runAction(async () => {
    const r = z.object({ idempotencyKey: z.string().max(64) }).safeParse(input);
    const found = r.success ? await findGuestPayment(r.data.idempotencyKey) : null;
    return { ok: true, data: found && asPaid(found) };
  });
}

const confirmSchema = z.object({
  razorpayOrderId: z.string().regex(/^order_\w{1,34}$/),
  razorpayPaymentId: z.string().regex(/^pay_\w{1,36}$/),
  signature: z.string().regex(/^[0-9a-f]{64}$/i),
});

/** Razorpay Checkout's signed result: confirms the payment and creates the order. */
export async function confirmQrOnlinePayment(input: z.input<typeof confirmSchema>): Promise<ActionResult<Paid>> {
  return runAction(async () => {
    const r = confirmSchema.safeParse(input);
    if (!r.success) throw new UserError("We couldn't confirm the payment. If money left your account, show this screen at the counter.");
    return { ok: true, data: asPaid(await confirmOnlinePayment(r.data)) };
  });
}
