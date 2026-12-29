"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { atomic } from "@kg/db";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { formatRupees } from "@kg/core/cash";
import { assertChangesOrders, assertOrderOffice, assertPermission } from "@/lib/auth/qr";
import { NO_SECTION_TODAY } from "@/lib/qr/section-choice";
import { getQrSetting, qrSettingWrite } from "@kg/qr/qr-setting";
import { checkTransition, OPEN_STATUSES } from "@kg/qr/order-status";
import { changeOrder, claimTicket, finishPickups, getOpenOrders, getOrder, type OrderView, releaseTicket, sectionNames } from "@kg/qr/orders";
import { giveRefund } from "@kg/qr/refunds";
import { cleanHandledBy, cleanSectionIds, type OrderCard, orderCards, requestedParts, unfinishedParts, WORKFLOWS } from "@kg/qr/routing";
import { activeSections, deliveryNeeds } from "@kg/qr/section-people";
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

type Card = OrderCard<OrderView>;

/**
 * The order, with its cards on this person's Orders screen: only what their section today has to do
 * with it. Refuses an order of other sections; the office (`sections` null) has every one.
 */
async function orderFor(id: string, sections: string[] | null): Promise<{ order: OrderView; cards: Card[] }> {
  const [order, { pickupStep }] = await Promise.all([getOrder(id), getQrSetting()]);
  if (!order) throw new UserError("This order no longer exists. Reload the page.");
  const cards = sections === null ? orderCards([order], null, pickupStep) : sections.flatMap((s) => orderCards([order], s, pickupStep));
  if (sections !== null && cards.length === 0) throw new UserError(sections.length ? "This order is for another section." : NO_SECTION_TODAY);
  return { order, cards };
}

/** Delivering, fetching and cancelling are for the section that has the guest. */
const hasGuest = (cards: readonly Card[], partNo?: number | null) => cards.some((c) => c.hands && (partNo == null || c.partNo === null || c.partNo === partNo));
const OTHER_SECTION = "Another section delivers this order.";

const done = (message: string): ActionResult => {
  refresh();
  return { ok: true, message };
};

const partSchema = z.number().int().min(1).max(50);
const stepSchema = z.object({ id: uuidSchema, partNos: z.array(partSchema).min(1).max(50) });

/** Moves the parts a card's button stands for. With one status for the whole order, always all of them. */
async function step(input: z.input<typeof stepSchema>, to: "preparing" | "ready", message: (order: OrderView) => string): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps, sections } = await assertChangesOrders();
    const v = parsed(stepSchema, input);
    const { order, cards } = await orderFor(v.id, sections);
    const partNos = order.workflow === "single" ? order.parts.map((p) => p.partNo) : [...new Set(v.partNos)];
    const parts = order.parts.filter((p) => partNos.includes(p.partNo));
    if (parts.length !== partNos.length) throw new UserError("This order changed. Reload the page.");
    const problem = parts.map((p) => checkTransition(p.status, to, caps)).find((x) => x !== null);
    if (problem) throw new UserError(problem);
    const own = (c: Card) =>
      (to === "preparing" ? c.step === "accept" : c.step === "done" || c.step === "call") && v.partNos.every((n) => c.stepParts.includes(n));
    if (sections !== null && !cards.some(own)) throw new UserError("That is another section's part of the order.");
    await changeOrder(order, { to, partNos }, session.userId, "QR_ORDER_STATUS");
    return done(message(order));
  });
}

/** New → Preparing. */
export async function acceptQrOrder(input: { id: string; partNos: number[] }): Promise<ActionResult> {
  return step(input, "preparing", (o) => `Order ${o.number} accepted.`);
}

/** The delivering section fetched what other sections made: with its own items, the whole order is ready. */
export async function pickUpQrOrder(input: { id: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, sections } = await assertChangesOrders();
    const v = parsed(z.object({ id: uuidSchema }), input);
    const { order, cards } = await orderFor(v.id, sections);
    if (!hasGuest(cards)) throw new UserError(OTHER_SECTION);
    const names = await sectionNames();
    const nameOf = (id: string | null) => (id && names[id]) || "Another section";
    const [waiting] = unfinishedParts(order);
    if (waiting) throw new UserError(`${nameOf(waiting.sectionId)} isn't done with its part of this order yet.`);
    const toFetch = requestedParts(order).filter((p) => !p.pickedUpAt && p.status === "ready");
    if (toFetch.length === 0) throw new UserError("There is nothing to pick up for this order. The page now shows it as it is.");
    const own = order.parts.filter((p) => p.status === "preparing" || p.status === "accepted").map((p) => p.partNo);
    const note = `Picked up from ${[...new Set(toFetch.map((p) => nameOf(p.sectionId)))].join(" and ")}`;
    await changeOrder(order, { to: "ready", partNos: own, pickedUp: { partNos: toFetch.map((p) => p.partNo), note } }, session.userId, "QR_ORDER_PICKED_UP");
    return done(`Order ${order.number} is ready.`);
  });
}

/** A section's part is made, or an order to collect is ready at the counter. */
export async function finishQrOrder(input: { id: string; partNos: number[] }): Promise<ActionResult> {
  return step(input, "ready", (o) =>
    o.delivery === "collect" && unfinishedParts(o).length === 0
      ? `Order ${o.number}: the guest is told to collect it.`
      : `Order ${o.number}: ready to pick up.`,
  );
}

const isSplit = (o: OrderView) => o.workflow === "separate" && o.parts.length > 1;

/** Preparing → Delivered: the guest has the order, or the part a section delivers itself. */
export async function deliverQrOrder(input: { id: string; partNo?: number | null }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps, sections } = await assertChangesOrders();
    const v = parsed(z.object({ id: uuidSchema, partNo: partSchema.nullable().optional() }), input);
    const { order, cards } = await orderFor(v.id, sections);
    const part = isSplit(order) ? order.parts.find((p) => p.partNo === v.partNo) : null;
    if (part === undefined) throw new UserError("Each section delivers its own part of this order. Pick a section's part.");
    const problem = checkTransition(part?.status ?? order.status, "served", caps);
    if (problem) throw new UserError(problem);
    if (!hasGuest(cards, part?.partNo)) throw new UserError(OTHER_SECTION);
    const [waiting] = unfinishedParts(order);
    if (waiting) {
      const name = waiting.sectionId ? (await sectionNames())[waiting.sectionId] : null;
      throw new UserError(`${name ?? "Another section"} isn't done with its part of this order yet.`);
    }
    const [toFetch] = (await getQrSetting()).pickupStep ? requestedParts(order).filter((p) => !p.pickedUpAt) : [];
    if (toFetch)
      throw new UserError(`Pick up the items from ${(await sectionNames())[toFetch.sectionId!] ?? "the other section"} first, then tap Order ready.`);
    await changeOrder(order, { to: "served", partNos: part ? [part.partNo] : null }, session.userId, "QR_ORDER_HANDED_OVER");
    const more = part && order.parts.some((p) => p !== part && OPEN_STATUSES.includes(p.status));
    return done(more ? `Your part of order ${order.number} is delivered.` : `Order ${order.number} delivered.`);
  });
}

/**
 * Cancels an open order, or one section's part of it (`partNo`), with the reason (roles that can
 * cancel orders). What was delivered stays delivered. The app gives no money back: it puts down the
 * cash the guest must get for what was cancelled, and tells the office.
 */
export async function cancelQrOrder(input: { id: string; partNo?: number | null; reason: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, caps, sections } = await assertChangesOrders();
    const v = parsed(
      z.object({ id: uuidSchema, partNo: partSchema.nullable().optional(), reason: z.string().trim().min(3, "Say why").max(200, "At most 200 characters") }),
      input,
    );
    const { order, cards } = await orderFor(v.id, sections);
    const problem = checkTransition(order.status, "cancelled", caps);
    if (problem) throw new UserError(problem);
    const partNo = isSplit(order) ? (v.partNo ?? null) : null;
    if (sections !== null && isSplit(order) && partNo === null) throw new UserError("Cancel your own section's part. The office can cancel the whole order.");
    if (!hasGuest(cards, partNo)) throw new UserError(OTHER_SECTION);
    const parts = order.parts.filter((p) => OPEN_STATUSES.includes(p.status) && (partNo === null || p.partNo === partNo));
    if (parts.length === 0) throw new UserError("This part is already delivered or cancelled. Reload the page.");
    const { refundPaise } = await changeOrder(
      order,
      { to: "cancelled", partNos: parts.map((p) => p.partNo), cancelReason: v.reason },
      session.userId,
      "QR_ORDER_CANCELLED",
      v.reason,
    );
    const what = parts.length < order.parts.length ? `Part of order ${order.number}` : `Order ${order.number}`;
    return done(`${what} cancelled.${refundPaise ? ` The guest must get ${formatRupees(refundPaise)} back in cash. The office is told.` : ""}`);
  });
}

/** The office gave a guest their cash back. */
export async function giveQrRefund(input: { id: string; note?: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertOrderOffice();
    const v = parsed(z.object({ id: uuidSchema, note: z.string().trim().max(200, "At most 200 characters").optional() }), input);
    const paise = await giveRefund(v.id, session.userId, v.note || null);
    return done(`${formatRupees(paise)} recorded as given back in cash.`);
  });
}

const ticketSchema = z.object({ id: uuidSchema, partNo: partSchema });

/** Tickets are printed where the part is made. */
async function assertOwnTicket(v: { id: string; partNo: number }, sections: string[] | null) {
  if (sections === null) return;
  const { cards } = await orderFor(v.id, sections);
  if (!cards.some((c) => c.makes.includes(v.partNo))) throw new UserError("That ticket is another section's.");
}

/**
 * Before a kitchen ticket prints. `once` (automatic printing): `print` is false when another screen
 * already printed it.
 */
export async function claimQrTicket(input: { id: string; partNo: number; once: boolean }): Promise<ActionResult<{ print: boolean }>> {
  return runAction(async () => {
    const { session, sections } = await assertChangesOrders();
    const v = parsed(ticketSchema.extend({ once: z.boolean() }), input);
    await assertOwnTicket(v, sections);
    return { ok: true, data: { print: await claimTicket(v.id, v.partNo, session.userId, v.once) } };
  });
}

/** The printer failed: the ticket counts as not printed, so it can be tried again. */
export async function releaseQrTicket(input: { id: string; partNo: number }): Promise<ActionResult> {
  return runAction(async () => {
    const { session } = await assertChangesOrders();
    const v = parsed(ticketSchema, input);
    // Only the person who claimed it can (releaseTicket).
    await releaseTicket(v.id, v.partNo, session.userId);
    return { ok: true };
  });
}

/** Stops new orders for now, with what guests should read, or takes them again. */
export async function setQrPaused(input: { paused: boolean; note?: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { session } = await assertChangesOrders();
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
  handledBy: z.record(uuidSchema, uuidSchema),
  noDeliveries: z.array(uuidSchema).max(30),
  pickupStep: z.boolean(),
  hideGuest: z.boolean(),
  deliveries: z.array(z.enum(DELIVERIES)).max(3),
  windows: z.object({
    opensMin: z.number().int().min(0, "0 or more").max(180, "At most 180"),
    closesMin: z.number().int().min(0, "0 or more").max(120, "At most 120"),
    intervalCutoffMin: z.number().int().min(0, "0 or more").max(60, "At most 60"),
  }),
});
export type QrOptionsInput = z.input<typeof optionsSchema>;

/** Admin → Settings → QR ordering: whether guests can order, how they get it, and when shows take orders. */
export async function saveQrOptions(input: QrOptionsInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("settings");
    const v = parsed(optionsSchema, input);
    const current = await getQrSetting();
    if (!current.enabled) throw new UserError("Turn QR ordering on first.");
    const deliveries = DELIVERIES.filter((d) => v.deliveries.includes(d));
    if (v.guestsCanOrder && deliveriesNow(deliveries, v.useShows).length === 0)
      throw new UserError("Pick at least one way guests get their order.", { deliveries: "Pick at least one" });
    if (v.guestsCanOrder && !current.onlinePayments) {
      throw new UserError("Guests pay online when they order. Ask a super admin to turn on online payment in Payments first.", {
        guestsCanOrder: "Online payment is off",
      });
    }
    const noDeliveries = cleanSectionIds(v.noDeliveries);
    const handledBy = cleanHandledBy(v.handledBy, noDeliveries);
    if (Object.keys(handledBy).length !== Object.keys(v.handledBy).length)
      throw new UserError("A section that takes orders for another one must have its own orders.");
    const active = new Set((await activeSections()).map((s) => s.id));
    if ([...Object.entries(handledBy).flat(), ...noDeliveries.filter((id) => !current.noDeliveries.includes(id))].some((id) => !active.has(id)))
      throw new UserError("One of those sections isn't in use any more. Reload the page.");
    const stopping = noDeliveries.filter((id) => !current.noDeliveries.includes(id));
    if (stopping.length > 0) {
      const needed = await deliveryNeeds(stopping, noDeliveries);
      if (needed) throw new UserError(needed);
      const open = (await getOpenOrders()).find((o) =>
        [o.serveSectionId, ...o.parts.map((p) => p.sectionId)].some((id) => id !== null && stopping.includes(id)),
      );
      if (open) throw new UserError(`Finish order #${open.number} first: a section you set to No deliveries is still working on it.`);
    }
    const before = {
      guestsCanOrder: current.guestsCanOrder,
      useShows: current.useShows,
      workflow: current.workflow,
      handledBy: current.handledBy,
      noDeliveries: current.noDeliveries,
      pickupStep: current.pickupStep,
      hideGuest: current.hideGuest,
      deliveries: current.deliveries,
      windows: current.windows,
    };
    const after = {
      guestsCanOrder: v.guestsCanOrder,
      useShows: v.useShows,
      workflow: v.workflow,
      handledBy,
      noDeliveries,
      pickupStep: v.pickupStep,
      hideGuest: v.hideGuest,
      deliveries,
      windows: v.windows,
    };
    await atomic([...qrSettingWrite(current, after, session, "QR_OPTIONS_SET", { oldValue: before, newValue: after })]);
    // Orders that were only waiting for the pick-up to be confirmed are ready now.
    if (current.pickupStep && !v.pickupStep) await finishPickups(session.userId);
    return done(v.guestsCanOrder ? "Saved. Guests can order from their screen's QR code." : "Saved. Guests can't order yet.");
  });
}
