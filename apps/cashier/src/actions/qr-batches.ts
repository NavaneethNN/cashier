"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { formatTime } from "@kg/core/dates";
import { assertChangesOrders } from "@/lib/auth/qr";
import { floorCards, isWaiting } from "@/lib/qr/attention";
import { groupKot, type GroupKot, staffKot, type StaffKot } from "@/lib/qr/batch-kot";
import { forFloor } from "@/lib/qr/order-view";
import { NO_SECTION_TODAY } from "@/lib/qr/section-choice";
import { uuidSchema } from "@/lib/validation";
import { claimBatchPrint, getRun, recentRuns, startRun, stopRun } from "@kg/qr/batch-store";
import { BATCH_MODES, DEFAULT_TIMER_MINUTES, INTERVAL_MINUTES, TIMER_CHOICES, windowByNo } from "@kg/qr/batches";
import { checkTransition } from "@kg/qr/order-status";
import { changeOrder, getOrdersBetween, markTicketsPrinted, type OrderView, sectionNames } from "@kg/qr/orders";
import { getQrSetting } from "@kg/qr/qr-setting";
import { deliverySections } from "@kg/qr/section-people";

/*
 * Interval Mode and timer mode on the staff Orders screen (rules: packages/qr/src/batches.ts).
 * Whoever may change orders in a section can turn them on and off for it, and print a group's KOTs.
 */

function parsed<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError("Please check what you picked and try again.");
  return r.data;
}

/** After assertChangesOrders: this section is one the person changes orders in (the office: any). */
function checkSection(sections: string[] | null, sectionId: string) {
  if (sections !== null && !sections.includes(sectionId)) throw new UserError(sections.length ? "That is another section's Orders screen." : NO_SECTION_TODAY);
}

const startSchema = z.object({
  sectionId: uuidSchema,
  mode: z.enum(BATCH_MODES),
  minutes: z
    .number()
    .int()
    .refine((n) => (TIMER_CHOICES as readonly number[]).includes(n))
    .optional(),
});

/** Turns Interval Mode (20 minutes) or timer mode (a group every few minutes) on for a section. */
export async function startQrBatchMode(input: z.input<typeof startSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const { session, sections } = await assertChangesOrders();
    const v = parsed(startSchema, input);
    checkSection(sections, v.sectionId);
    if (!(await deliverySections()).some((s) => s.id === v.sectionId)) throw new UserError("This section doesn't take QR orders.");
    const minutes = v.mode === "timer" ? (v.minutes ?? DEFAULT_TIMER_MINUTES) : INTERVAL_MINUTES;
    await startRun(v.sectionId, v.mode, minutes, session);
    refresh();
    return {
      ok: true,
      message:
        v.mode === "interval"
          ? `Interval Mode is on. New orders are grouped without ringing, and it turns off by itself in ${INTERVAL_MINUTES} minutes.`
          : `Timer mode is on. New orders are grouped every ${minutes} minutes without ringing.`,
    };
  });
}

/** Turns the section's Interval Mode or timer mode off now. Its last group closes and can be printed. */
export async function stopQrBatchMode(input: { sectionId: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { session, sections } = await assertChangesOrders();
    const v = parsed(z.object({ sectionId: uuidSchema }), input);
    checkSection(sections, v.sectionId);
    const stopped = await stopRun(v.sectionId, session);
    refresh();
    return { ok: true, message: stopped ? "Turned off. Print the group's KOTs now." : "It was already off." };
  });
}

type Card = ReturnType<typeof floorCards>[number];

/** Runs `fn` on each, a few at a time. */
async function eachLimited<T>(list: readonly T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, list.length) }, async () => {
      while (next < list.length) await fn(list[next++]!);
    }),
  );
}

export type BatchPrint = { print: boolean; staff?: StaffKot; group?: GroupKot; accepted?: number; skipped?: number };

const printSchema = z.object({ runId: uuidSchema, windowNo: z.number().int().min(0).max(2000), once: z.boolean() });

/**
 * A closed group's KOTs, worked out from the orders as they are now, and its orders accepted.
 * The KOTs hold the orders still waiting to be accepted (accepted here, so they go to Preparing and
 * their single tickets don't print). When none wait, it is a reprint of the whole group. `once`
 * (automatic printing): `print` is false when another screen already printed it.
 */
export async function printQrBatch(input: z.input<typeof printSchema>): Promise<ActionResult<BatchPrint>> {
  return runAction<BatchPrint>(async () => {
    const { session, caps, sections } = await assertChangesOrders();
    const v = parsed(printSchema, input);
    const run = await getRun(v.runId);
    if (!run) throw new UserError("This group is no longer on the screen. Reload the page.");
    checkSection(sections, run.sectionId);
    const { now } = await recentRuns();
    const window = windowByNo(run, v.windowNo, now);
    if (!window) throw new UserError("This group is no longer on the screen. Reload the page.");
    if (!window.closed) throw new UserError(`This group is still taking orders until ${formatTime(window.to)}. Turn the mode off to close it now.`);
    const [orders, setting, names] = await Promise.all([getOrdersBetween(window.from, window.to), getQrSetting(), sectionNames()]);
    const cards = floorCards(orders.map(forFloor), run.sectionId, setting);
    const fresh = cards.filter(isWaiting);
    const inKot = fresh.length > 0 ? fresh : cards;
    if (inKot.length === 0) throw new UserError("This group has no orders left to print.");
    if (!(await claimBatchPrint(run.id, window.no, session.userId, v.once))) return { ok: true, data: { print: false } };

    // Accept what waits, as each order's Accept button would.
    const byId = new Map<string, OrderView>(orders.map((o) => [o.id, o]));
    let accepted = 0;
    let skipped = 0;
    await eachLimited(fresh, 6, async (c: Card) => {
      const order = byId.get(c.order.id)!;
      const partNos = order.workflow === "single" ? order.parts.map((p) => p.partNo) : c.stepParts;
      const parts = order.parts.filter((p) => partNos.includes(p.partNo));
      if (parts.length === 0 || parts.some((p) => checkTransition(p.status, "preparing", caps) !== null)) {
        skipped += 1;
        return;
      }
      try {
        await changeOrder(order, { to: "preparing", partNos }, session.userId, "QR_ORDER_STATUS", "Accepted with the interval KOT");
        accepted += 1;
      } catch (e) {
        // Someone changed it meanwhile (accepted or cancelled it): it is left as they did.
        if (!(e instanceof UserError)) throw e;
        skipped += 1;
      }
    });
    // Their own tickets count as printed: the KOTs carry them.
    await markTicketsPrinted(
      inKot.flatMap((c) => c.makes.map((partNo) => ({ orderId: c.order.id, partNo }))),
      session.userId,
    );

    const section = names[run.sectionId] ?? "Section";
    const meta = { mode: run.mode, section, from: formatTime(window.from), to: formatTime(window.to) };
    refresh();
    return { ok: true, data: { print: true, staff: staffKot(inKot, meta, names), group: groupKot(inKot, meta), accepted, skipped } };
  });
}

