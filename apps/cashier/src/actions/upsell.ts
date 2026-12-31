"use server";

import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@kg/db";
import { qrMenuItems, qrMenuItemSizes, qrUpsells } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditStatement } from "@kg/core/audit";
import { QrInputError } from "@kg/qr/errors";
import { getQrSetting, qrSettingWrite } from "@kg/qr/qr-setting";
import { checkUpsellRule, HEADLINE_MAX, UPSELL_ACTIONS, UPSELL_STRATEGY_KEYS, type UpsellMenuItem, type UpsellStrategy } from "@kg/qr/upsell";
import { assertPermission } from "@/lib/auth/dal";
import { fieldErrorsOf, uuidSchema } from "@/lib/validation";

/*
 * Admin → Upsell. Setup, like the QR menu: shared by real and test mode, audited in the real log.
 * Nothing here touches prices: the server prices every order from the menu.
 */

function parsed<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(r.error));
  return r.data;
}

const done = (message: string): ActionResult => {
  refresh();
  return { ok: true, message };
};

const ruleSchema = z.object({
  id: uuidSchema.optional(),
  strategy: z.enum(UPSELL_STRATEGY_KEYS as [UpsellStrategy, ...UpsellStrategy[]]).default("upgrade"),
  sourceItemId: uuidSchema,
  sourceSizeId: uuidSchema.nullable(),
  targetItemId: uuidSchema,
  targetSizeId: uuidSchema.nullable(),
  action: z.enum(UPSELL_ACTIONS),
  headline: z
    .string()
    .trim()
    .max(HEADLINE_MAX, `At most ${HEADLINE_MAX} characters`)
    .transform((v) => v.replace(/\s+/g, " ") || null),
});
export type UpsellInput = z.input<typeof ruleSchema>;

/** The menu items a rule names, with their sizes in use, to check it. */
async function menuItemsFor(ids: string[]): Promise<UpsellMenuItem[]> {
  const [items, sizes] = await Promise.all([
    db.select({ id: qrMenuItems.id, name: qrMenuItems.name, isActive: qrMenuItems.isActive }).from(qrMenuItems).where(inArray(qrMenuItems.id, ids)),
    db
      .select({ id: qrMenuItemSizes.id, itemId: qrMenuItemSizes.menuItemId })
      .from(qrMenuItemSizes)
      .where(and(inArray(qrMenuItemSizes.menuItemId, ids), eq(qrMenuItemSizes.isActive, true))),
  ]);
  return items.map((i) => ({ ...i, sizeIds: sizes.filter((z) => z.itemId === i.id).map((z) => z.id) }));
}

/** Adds an upsell rule, or changes one. */
export async function saveUpsell(input: UpsellInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_upsell", "EDIT");
    const v = parsed(ruleSchema, input);
    const items = await menuItemsFor([...new Set([v.sourceItemId, v.targetItemId])]);
    try {
      checkUpsellRule({ from: { itemId: v.sourceItemId, sizeId: v.sourceSizeId }, to: { itemId: v.targetItemId, sizeId: v.targetSizeId } }, items);
    } catch (e) {
      if (e instanceof QrInputError) throw new UserError(e.message);
      throw e;
    }
    const [clash] = await db
      .select({ id: qrUpsells.id })
      .from(qrUpsells)
      .where(
        and(
          eq(qrUpsells.strategy, v.strategy),
          eq(qrUpsells.sourceItemId, v.sourceItemId),
          v.sourceSizeId ? eq(qrUpsells.sourceSizeId, v.sourceSizeId) : isNull(qrUpsells.sourceSizeId),
          v.id ? ne(qrUpsells.id, v.id) : undefined,
        ),
      );
    if (clash) throw new UserError("This item already has a suggestion. Edit that rule instead.", { sourceItemId: "Already has a suggestion" });
    const values = {
      strategy: v.strategy,
      sourceItemId: v.sourceItemId,
      sourceSizeId: v.sourceSizeId,
      targetItemId: v.targetItemId,
      targetSizeId: v.targetSizeId,
      action: v.action,
      headline: v.headline,
    };
    if (v.id) {
      const [cur] = await db.select().from(qrUpsells).where(eq(qrUpsells.id, v.id));
      if (!cur) throw new UserError("This rule no longer exists. Reload the page.");
      const old = {
        strategy: cur.strategy,
        sourceItemId: cur.sourceItemId,
        sourceSizeId: cur.sourceSizeId,
        targetItemId: cur.targetItemId,
        targetSizeId: cur.targetSizeId,
        action: cur.action,
        headline: cur.headline,
      };
      if (JSON.stringify(old) === JSON.stringify(values)) throw new UserError("Nothing changed.");
      await atomic([
        db.update(qrUpsells).set(values).where(eq(qrUpsells.id, v.id)),
        auditStatement({ userId: session.userId, action: "QR_UPSELL_UPDATED", entityType: "qr_upsell", entityId: v.id, oldValue: old, newValue: values }),
      ]);
      return done("Upsell rule saved.");
    }
    const id = crypto.randomUUID();
    const [{ top }] = await db
      .select({ top: sql<number>`coalesce(max(${qrUpsells.priority}), 0)` })
      .from(qrUpsells)
      .where(eq(qrUpsells.strategy, v.strategy));
    await atomic([
      db.insert(qrUpsells).values({ id, ...values, priority: Number(top) + 1, createdBy: session.userId }),
      auditStatement({ userId: session.userId, action: "QR_UPSELL_CREATED", entityType: "qr_upsell", entityId: id, newValue: values }),
    ]);
    return done("Upsell rule added. Guests see it the next time they open the menu.");
  });
}

/** Pauses a rule (kept, not shown to guests) or turns it back on. */
export async function setUpsellActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_upsell", "EDIT");
    const v = parsed(z.object({ id: uuidSchema, active: z.boolean() }), input);
    const [cur] = await db.select({ isActive: qrUpsells.isActive }).from(qrUpsells).where(eq(qrUpsells.id, v.id));
    if (!cur) throw new UserError("This rule no longer exists. Reload the page.");
    if (cur.isActive === v.active) return { ok: true };
    await atomic([
      db.update(qrUpsells).set({ isActive: v.active }).where(eq(qrUpsells.id, v.id)),
      auditStatement({ userId: session.userId, action: v.active ? "QR_UPSELL_RESUMED" : "QR_UPSELL_PAUSED", entityType: "qr_upsell", entityId: v.id }),
    ]);
    return done(v.active ? "Rule on: guests see it again." : "Rule paused.");
  });
}

/** Deletes a rule for good. */
export async function deleteUpsell(input: { id: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_upsell", "EDIT");
    const v = parsed(z.object({ id: uuidSchema }), input);
    const [cur] = await db.select().from(qrUpsells).where(eq(qrUpsells.id, v.id));
    if (!cur) return { ok: true };
    await atomic([
      db.delete(qrUpsells).where(eq(qrUpsells.id, v.id)),
      auditStatement({
        userId: session.userId,
        action: "QR_UPSELL_DELETED",
        entityType: "qr_upsell",
        entityId: v.id,
        oldValue: {
          sourceItemId: cur.sourceItemId,
          sourceSizeId: cur.sourceSizeId,
          targetItemId: cur.targetItemId,
          targetSizeId: cur.targetSizeId,
          action: cur.action,
        },
      }),
    ]);
    return done("Upsell rule deleted.");
  });
}

/** Turns the spend target on or off (./spend-target.ts works out each target; there is nothing else to set). */
export async function setSpendTarget(input: { on: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("qr_upsell", "EDIT");
    const { on } = parsed(z.object({ on: z.boolean() }), input);
    const current = await getQrSetting();
    if (current.spendTarget === on) return { ok: true };
    await atomic([
      ...qrSettingWrite(current, { spendTarget: on }, session, "QR_SPEND_TARGET_SET", {
        oldValue: { spendTarget: current.spendTarget },
        newValue: { spendTarget: on },
      }),
    ]);
    return done(on ? "Spend target on: guests see it the next time they open their bill." : "Spend target off.");
  });
}
