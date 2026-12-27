"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { atomic } from "@kg/db";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { assertPermission, assertThatQr } from "@/lib/auth/qr";
import { getQrSetting, qrSettingWrite } from "@kg/qr/qr-setting";
import { checkHandOver, checkPayment, checkTransition, isOrderStatus, PAYMENT_LABEL, PAYMENT_METHODS, STATUS_LABEL } from "@kg/qr/order-status";
import { changeOrder, claimTicket, getOrder, type OrderView, refundOnlinePayment, releaseTicket } from "@kg/qr/orders";
import { WORKFLOWS } from "@kg/qr/routing";
import { DELIVERIES, deliveriesNow } from "@kg/qr/seats";
import { MAX_PAUSE_NOTE } from "@kg/qr/settings";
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

const partSchema = z.number().int().min(1).max(50).nullable().optional();

/**
 * The part of an order a step is for, or null for the whole order: always whole with one status
 * for the order, always a part when several sections each handle their own.
 */
function partFor(order: OrderView, partNo: number | null | undefined, wholeOk: boolean) {
  if (order.workflow === "single" || order.parts.length < 2) return null;
  if (partNo === null || partNo === undefined) {
    if (wholeOk) return null;
    throw new UserError("This order is made by several sections. Pick a section's part.");
  }
  const part = order.parts.find((p) => p.partNo === partNo);
  if (!part) throw new UserError("This order changed. Reload the page.");
  return part;
}

/** Kitchen and counter: moves an order, or one section's part of it, to its next status (accepted, preparing, ready). */
export async function moveQrOrder(input: { id: string; to: string; partNo?: number | null }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps } = await assertThatQr();
    const v = parsed(z.object({ id: uuidSchema, to: z.string(), partNo: partSchema }), input);
    if (!isOrderStatus(v.to) || v.to === "served" || v.to === "cancelled" || v.to === "placed") throw new UserError("Invalid step.");
    const order = await orderFor(v.id);
    const part = partFor(order, v.partNo, false);
    const problem = checkTransition(part?.status ?? order.status, v.to, caps);
    if (problem) throw new UserError(problem);
    await changeOrder(order, { to: v.to, partNo: part?.partNo }, session.userId, "QR_ORDER_STATUS");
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
    await changeOrder(order, { paid: { method: v.method } }, session.userId, "QR_ORDER_PAID");
    return done(`Order ${order.number} paid by ${PAYMENT_LABEL[v.method]}.`);
  });
}

/**
 * Runner or counter: the guest has the order, or the part of it a section delivers itself. An
 * unpaid order needs how they paid (for the whole order, with the first part).
 */
export async function handOverQrOrder(input: { id: string; partNo?: number | null; method?: string | null }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps } = await assertThatQr();
    const v = parsed(z.object({ id: uuidSchema, partNo: partSchema, method: z.enum(PAYMENT_METHODS).nullable().optional() }), input);
    const order = await orderFor(v.id);
    const method = v.method ?? null;
    const part = order.workflow === "separate" ? partFor(order, v.partNo, false) : null;
    const problem = checkHandOver({ status: part?.status ?? order.status, paid: order.paid }, caps, method);
    if (problem) throw new UserError(problem);
    await changeOrder(order, { to: "served", partNo: part?.partNo, ...(!order.paid && method && { paid: { method } }) }, session.userId, "QR_ORDER_HANDED_OVER");
    return done(part && order.parts.some((p) => p !== part && p.status !== "served") ? `Your part of order ${order.number} handed over.` : `Order ${order.number} handed over.`);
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
    await changeOrder(order, { to: "cancelled", cancelReason: v.reason }, session.userId, "QR_ORDER_CANCELLED", v.reason);
    const money =
      order.paymentMethod === "online"
        ? ` ${refunded ? "The online payment was refunded in full" : "The online payment was already refunded"}; it reaches the guest in a few days.`
        : order.paid
          ? " It was paid: give the guest their money back."
          : "";
    return done(`Order ${order.number} cancelled.${money}`);
  });
}

/**
 * Before a kitchen ticket prints. `once` (automatic printing): `print` is false when another screen
 * already printed it.
 */
export async function claimQrTicket(input: { id: string; partNo: number; once: boolean }): Promise<ActionResult<{ print: boolean }>> {
  return runAction(async () => {
    const { session } = await assertThatQr();
    const v = parsed(z.object({ id: uuidSchema, partNo: z.number().int().min(1).max(50), once: z.boolean() }), input);
    return { ok: true, data: { print: await claimTicket(v.id, v.partNo, session.userId, v.once) } };
  });
}

/** The printer failed: the ticket counts as not printed, so it can be tried again. */
export async function releaseQrTicket(input: { id: string; partNo: number }): Promise<ActionResult> {
  return runAction(async () => {
    const { session } = await assertThatQr();
    const v = parsed(z.object({ id: uuidSchema, partNo: z.number().int().min(1).max(50) }), input);
    await releaseTicket(v.id, v.partNo, session.userId);
    return { ok: true };
  });
}

/** Kitchen, counter or office: stops new orders for now, with what guests should read, or takes them again. */
export async function setQrPaused(input: { paused: boolean; note?: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps } = await assertThatQr();
    if (!caps.prepares && !caps.handsOver && !caps.manages) throw new UserError("Your role can't pause ordering.");
    const v = parsed(z.object({ paused: z.boolean(), note: z.string().trim().max(MAX_PAUSE_NOTE, `At most ${MAX_PAUSE_NOTE} characters`).optional() }), input);
    const current = await getQrSetting();
    const pauseNote = v.paused ? v.note || null : null;
    if (current.paused === v.paused && current.pauseNote === pauseNote) return done(v.paused ? "Ordering is already paused." : "Guests can already order.");
    await atomic([
      ...qrSettingWrite(current, { paused: v.paused, pauseNote }, session, v.paused ? "QR_PAUSED" : "QR_RESUMED", {
        oldValue: { paused: current.paused },
        newValue: { paused: v.paused, ...(pauseNote && { note: pauseNote }) },
      }),
    ]);
    return done(v.paused ? "Ordering is paused. Orders already placed stay." : "Guests can order again.");
  });
}

/* ---------------------------------------------------------------- */
/* Settings                                                          */
/* ---------------------------------------------------------------- */

const optionsSchema = z.object({
  guestsCanOrder: z.boolean(),
  useShows: z.boolean(),
  workflow: z.enum(WORKFLOWS),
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
    if (v.guestsCanOrder && deliveriesNow(deliveries, v.useShows).length === 0) throw new UserError("Pick at least one way guests get their order.", { deliveries: "Pick at least one" });
    if (v.guestsCanOrder && !v.counterPayments && !current.onlinePayments) {
      throw new UserError("Guests need a way to pay: keep paying at the counter on, or ask a super admin to set up online payments.", { counterPayments: "Needed" });
    }
    const before = { guestsCanOrder: current.guestsCanOrder, useShows: current.useShows, workflow: current.workflow, deliveries: current.deliveries, counterPayments: current.counterPayments, windows: current.windows };
    const after = { guestsCanOrder: v.guestsCanOrder, useShows: v.useShows, workflow: v.workflow, deliveries, counterPayments: v.counterPayments, windows: v.windows };
    await atomic([...qrSettingWrite(current, after, session, "QR_OPTIONS_SET", { oldValue: before, newValue: after })]);
    return done(v.guestsCanOrder ? "Saved. Guests can order from their screen's QR code." : "Saved. Guests can't order yet.");
  });
}
