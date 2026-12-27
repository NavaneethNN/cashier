"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { atomic } from "@kg/db";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { assertPermission, assertThatQr } from "@/lib/auth/qr";
import { getQrSetting, qrSettingWrite } from "@kg/qr/qr-setting";
import { checkHandOver, checkPayment, checkTransition, isOrderStatus, PAYMENT_LABEL, PAYMENT_METHODS, STATUS_LABEL } from "@kg/qr/order-status";
import { changeOrder, getOrder, refundOnlinePayment } from "@kg/qr/orders";
import { DELIVERIES } from "@kg/qr/seats";
import { fieldErrorsOf, uuidSchema } from "@/lib/validation";

function parsed<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(r.error));
  return r.data;
}

/* ---------------------------------------------------------------- */
/* Staff                                                             */
/* ---------------------------------------------------------------- */

async function orderFor(id: string) {
  const order = await getOrder(id);
  if (!order) throw new UserError("This order no longer exists. Reload the page.");
  return order;
}

const done = (message: string): ActionResult => {
  refresh();
  return { ok: true, message };
};

/** Kitchen and counter: moves an order to its next status (accepted, preparing, ready). */
export async function moveQrOrder(input: { id: string; to: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps } = await assertThatQr();
    const v = parsed(z.object({ id: uuidSchema, to: z.string() }), input);
    if (!isOrderStatus(v.to) || v.to === "served" || v.to === "cancelled" || v.to === "placed") throw new UserError("Invalid step.");
    const order = await orderFor(v.id);
    const problem = checkTransition(order.status, v.to, caps);
    if (problem) throw new UserError(problem);
    await changeOrder(order.id, order, { status: v.to }, session.userId, "QR_ORDER_STATUS");
    return done(`Order ${order.number}: ${STATUS_LABEL[v.to]}.`);
  });
}

/** Counter: the guest paid. */
export async function payQrOrder(input: { id: string; method: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps } = await assertThatQr();
    const v = parsed(z.object({ id: uuidSchema, method: z.enum(PAYMENT_METHODS) }), input);
    const order = await orderFor(v.id);
    const problem = checkPayment(order, caps.takesPayments);
    if (problem) throw new UserError(problem);
    await changeOrder(order.id, order, { paid: { method: v.method } }, session.userId, "QR_ORDER_PAID");
    return done(`Order ${order.number} paid by ${PAYMENT_LABEL[v.method]}.`);
  });
}

/** Runner or counter: the guest has the order. An unpaid order needs how they paid. */
export async function handOverQrOrder(input: { id: string; method?: string | null }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps } = await assertThatQr();
    const v = parsed(z.object({ id: uuidSchema, method: z.enum(PAYMENT_METHODS).nullable().optional() }), input);
    const order = await orderFor(v.id);
    const method = v.method ?? null;
    const problem = checkHandOver(order, caps, method);
    if (problem) throw new UserError(problem);
    await changeOrder(order.id, order, { status: "served", handedOver: true, ...(!order.paid && method && { paid: { method } }) }, session.userId, "QR_ORDER_HANDED_OVER");
    return done(`Order ${order.number} handed over.`);
  });
}

/** Office (Edit on Orders): cancels an open order, with the reason. */
export async function cancelQrOrder(input: { id: string; reason: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps } = await assertThatQr();
    const v = parsed(z.object({ id: uuidSchema, reason: z.string().trim().min(3, "Say why").max(200, "At most 200 characters") }), input);
    const order = await orderFor(v.id);
    const problem = checkTransition(order.status, "cancelled", caps);
    if (problem) throw new UserError(problem);
    // Online payments are refunded through Razorpay first, so a failed refund leaves the order as it was.
    const refunded = order.paymentMethod === "online" ? await refundOnlinePayment(order.id, session.userId, v.reason) : null;
    await changeOrder(order.id, order, { status: "cancelled", cancelReason: v.reason }, session.userId, "QR_ORDER_CANCELLED", v.reason);
    const money =
      order.paymentMethod === "online"
        ? ` ${refunded ? "The online payment was refunded in full" : "The online payment was already refunded"}; it reaches the guest in a few days.`
        : order.paid
          ? " It was paid: give the guest their money back."
          : "";
    return done(`Order ${order.number} cancelled.${money}`);
  });
}

/* ---------------------------------------------------------------- */
/* Settings                                                          */
/* ---------------------------------------------------------------- */

const optionsSchema = z.object({
  guestsCanOrder: z.boolean(),
  deliveries: z.array(z.enum(DELIVERIES)).max(3),
  counterPayments: z.boolean(),
  windows: z.object({
    opensMin: z.number().int().min(0, "0 or more").max(180, "At most 180"),
    closesMin: z.number().int().min(0, "0 or more").max(120, "At most 120"),
    intervalCutoffMin: z.number().int().min(0, "0 or more").max(60, "At most 60"),
  }),
});
export type QrOptionsInput = z.input<typeof optionsSchema>;

/** Admin → Settings → QR ordering: whether guests can order, how they get it and pay, and when shows take orders. */
export async function saveQrOptions(input: QrOptionsInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("settings");
    const v = parsed(optionsSchema, input);
    const current = await getQrSetting();
    if (!current.enabled) throw new UserError("Turn QR ordering on first.");
    const deliveries = DELIVERIES.filter((d) => v.deliveries.includes(d));
    if (v.guestsCanOrder && deliveries.length === 0) throw new UserError("Pick at least one way guests get their order.", { deliveries: "Pick at least one" });
    if (v.guestsCanOrder && !v.counterPayments && !current.onlinePayments) {
      throw new UserError("Guests need a way to pay: keep paying at the counter on, or ask a super admin to set up online payments.", { counterPayments: "Needed" });
    }
    const before = { guestsCanOrder: current.guestsCanOrder, deliveries: current.deliveries, counterPayments: current.counterPayments, windows: current.windows };
    const after = { guestsCanOrder: v.guestsCanOrder, deliveries, counterPayments: v.counterPayments, windows: v.windows };
    await atomic([...qrSettingWrite(current, after, session, "QR_OPTIONS_SET", { oldValue: before, newValue: after })]);
    return done(v.guestsCanOrder ? "Saved. Guests can order from their screen's QR code." : "Saved. Guests can't order yet.");
  });
}
