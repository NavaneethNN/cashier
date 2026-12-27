"use server";

import { and, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { atomic, db } from "@kg/db";
import { dataTables } from "@kg/core/test-mode";

import { type ActionResult, type FieldErrors, runAction, UserError } from "@kg/core/action";
import { auditInto, auditTable } from "@kg/core/audit";
import { assertCounter } from "@/lib/auth/dal";
import { isCountShift, SHIFT_LABEL, type CountShift } from "@/lib/count-shift";
import { getSectionMovements } from "@/lib/data/movements";
import { getCountableProducts } from "@/lib/data/products";
import { getBusinessDate } from "@kg/core/dates";
import { assertStockOpen } from "@/lib/data/shifts";
import { parseOptionalQuantity, sameQuantity, toDbQuantity } from "@kg/core/quantity";

export type MovementInput = {
  sectionId: string;
  businessDate: string;
  shift: CountShift;
  /** productId → raw text of the receipt and the rejection (blank = none). */
  values: Record<string, { receipt?: string; rejection?: string }>;
};

/**
 * Saves a section's receipts and rejections for a shift. Separate from the closing
 * count, and entered by any staff allocated to the section. Can be changed until the
 * administrator closes the section's count for that shift. Only changed products are
 * written, so each keeps the name of whoever entered it.
 */
export async function saveMovements(input: MovementInput): Promise<ActionResult> {
  return runAction(async () => {
    const { stockEntries, stockMovements } = await dataTables();
    const { session, section } = await assertCounter(input?.sectionId);
    if (!input || typeof input.values !== "object" || input.values === null) throw new UserError("Invalid submission.");
    if (!isCountShift(input.shift)) throw new UserError("Invalid shift. Please reload the page.");
    if (input.businessDate !== getBusinessDate())
      throw new UserError("The business date has changed since this page was opened. Please reload the page.");
    const { businessDate, shift } = input;
    await assertStockOpen(session.userId, businessDate, shift);

    const [products, existing, [entry]] = await Promise.all([
      getCountableProducts(section.id),
      getSectionMovements(section.id, businessDate, shift),
      db
        .select({ closedAt: stockEntries.closedAt })
        .from(stockEntries)
        .where(
          and(
            eq(stockEntries.sectionId, section.id),
            eq(stockEntries.businessDate, businessDate),
            eq(stockEntries.shift, shift),
          ),
        ),
    ]);
    if (entry?.closedAt)
      throw new UserError(`${SHIFT_LABEL[shift]} stock is closed by the administrator. Ask them to reopen it to make changes.`);
    const known = new Map(products.map((p) => [p.productId, p]));
    if (Object.keys(input.values).some((id) => !known.has(id)))
      throw new UserError("The product list was changed by Admin. Please reload the page.");

    const errors: FieldErrors = {};
    const before = new Map(existing.map((m) => [m.productId, m]));
    const changes: { productId: string; productName: string; receipt: number | null; rejection: number | null }[] = [];
    for (const [productId, raw] of Object.entries(input.values)) {
      const receipt = parseOptionalQuantity(raw?.receipt);
      const rejection = parseOptionalQuantity(raw?.rejection);
      if (!receipt.ok) errors[`${productId}:receipt`] = receipt.error;
      if (!rejection.ok) errors[`${productId}:rejection`] = rejection.error;
      if (!receipt.ok || !rejection.ok) continue;
      const old = before.get(productId);
      if (sameQuantity(old?.receipt ?? null, receipt.value) && sameQuantity(old?.rejection ?? null, rejection.value)) continue;
      changes.push({ productId, productName: known.get(productId)!.productName, receipt: receipt.value, rejection: rejection.value });
    }
    if (Object.keys(errors).length) throw new UserError("Please correct the highlighted quantities.", errors);
    if (changes.length === 0) return { ok: true, message: "Nothing changed." };

    const key = (productId: string) =>
      and(
        eq(stockMovements.sectionId, section.id),
        eq(stockMovements.businessDate, businessDate),
        eq(stockMovements.shift, shift),
        eq(stockMovements.productId, productId),
      );
    const dbQty = (v: number | null) => (v === null ? null : toDbQuantity(v));
    const now = new Date();
    // First statement of the batch (one transaction): hold the shift's entry row and fail if it
    // has been closed since the check above, so a close or a sheet lock landing in between can't
    // let receipts in afterwards (division by zero is how plain SQL refuses).
    const stillOpen = db.execute(
      sql`SELECT 1 / (CASE WHEN ${stockEntries.closedAt} IS NULL THEN 1 ELSE 0 END) FROM ${stockEntries}
          WHERE ${stockEntries.sectionId} = ${section.id} AND ${stockEntries.businessDate} = ${businessDate} AND ${stockEntries.shift} = ${shift}
          FOR SHARE`,
    );
    const closedMeanwhile = () =>
      new UserError(`${SHIFT_LABEL[shift]} stock was just closed by the administrator. Ask them to reopen it to make changes.`);
    try {
      await atomic([
        stillOpen,
        ...changes.map((c) =>
          c.receipt === null && c.rejection === null
            ? db.delete(stockMovements).where(key(c.productId))
            : db
                .insert(stockMovements)
                .values({
                  sectionId: section.id,
                  businessDate,
                  shift,
                  productId: c.productId,
                  productName: c.productName,
                  receipt: dbQty(c.receipt),
                  rejection: dbQty(c.rejection),
                  enteredBy: session.fullName,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: [stockMovements.sectionId, stockMovements.businessDate, stockMovements.shift, stockMovements.productId],
                  set: {
                    productName: c.productName,
                    receipt: dbQty(c.receipt),
                    rejection: dbQty(c.rejection),
                    enteredBy: session.fullName,
                    updatedAt: sql`excluded.updated_at`,
                  },
                }),
        ),
        auditInto(await auditTable(), {
          userId: session.userId,
          action: "RECEIPTS_SAVED",
          entityType: "stock_movement",
          entityId: `${section.id}:${businessDate}:${shift}`,
          newValue: {
            section: section.name,
            businessDate,
            shift,
            changes: changes.map((c) => ({
              product: c.productName,
              receipt: c.receipt,
              rejection: c.rejection,
              before: { receipt: before.get(c.productId)?.receipt ?? null, rejection: before.get(c.productId)?.rejection ?? null },
            })),
          },
        }),
      ]);
    } catch (error) {
      if (isDivisionByZero(error)) throw closedMeanwhile();
      throw error;
    }
    refresh();
    return {
      ok: true,
      message: `Saved ${changes.length} product${changes.length === 1 ? "" : "s"} for the ${SHIFT_LABEL[shift].toLowerCase()}.`,
    };
  });
}

/** The "closed meanwhile" guard above failed (Postgres division_by_zero, possibly wrapped by the driver). */
function isDivisionByZero(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    if ((e as { code?: unknown }).code === "22012") return true;
  }
  return false;
}
