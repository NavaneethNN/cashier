"use server";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { atomic, db } from "@/db";
import { auditLogs, stockEntries, stockEntryItems } from "@/db/schema";
import { type ActionResult, runAction, UserError, type FieldErrors } from "@/lib/action";
import { auditStatement } from "@/lib/audit";
import { assertStaff } from "@/lib/auth/dal";
import { getCountableProducts } from "@/lib/data/products";
import { getEntry } from "@/lib/data/stock";
import { getBusinessDate } from "@/lib/dates";
import { available, parseQuantity, toDbQuantity } from "@/lib/quantity";
import { pgArray } from "@/lib/sql-arrays";
import { fieldErrorsOf, staffNameSchema } from "@/lib/validation";

/*
 * Each submission is validated against a fresh read, then written as ONE
 * atomic batch (single round trip, single transaction). Concurrency rules are
 * enforced by the database itself:
 *  - opening: the unique (section_id, business_date) index rejects a second
 *    opening for the same day, rolling back the whole batch;
 *  - closing: a conditional status flip (OPENING_COMPLETED → COMPLETED) gates
 *    the item and audit writes in the same transaction, so a second device
 *    changes nothing.
 * A check constraint also guarantees closing ≤ opening + adjustment.
 */

export type CountInput = {
  /** The business date the form was rendered for; guards against day roll-over. */
  businessDate: string;
  staffName: string;
  /** productId → raw quantity text */
  quantities: Record<string, string>;
};

function commonChecks(input: CountInput): string {
  if (!input || typeof input !== "object" || typeof input.quantities !== "object" || input.quantities === null) {
    throw new UserError("Invalid submission.");
  }
  if (input.businessDate !== getBusinessDate()) {
    throw new UserError("The business date has changed since this page was opened. Please reload the page.");
  }
  const name = staffNameSchema.safeParse(input.staffName ?? "");
  if (!name.success) throw new UserError("Please enter your name.", { staffName: fieldErrorsOf(name.error).form });
  return name.data;
}

export async function submitOpening(input: CountInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStaff();
    const staffName = commonChecks(input);
    const { id: sectionId, name: sectionName } = session.section;
    const businessDate = input.businessDate;

    const productsList = await getCountableProducts(sectionId);
    if (productsList.length === 0) throw new UserError("No products are assigned to this section yet.");
    const known = new Set(productsList.map((p) => p.productId));
    if (Object.keys(input.quantities).some((id) => !known.has(id))) {
      throw new UserError("The product list was changed by Admin. Please reload the page and recount.");
    }

    const errors: FieldErrors = {};
    const values = productsList.map((p) => {
      const parsed = parseQuantity(input.quantities[p.productId]);
      if (!parsed.ok) errors[p.productId] = parsed.error;
      return { ...p, opening: parsed.ok ? parsed.value : 0 };
    });
    if (Object.keys(errors).length) throw new UserError("Please enter a valid quantity for every product.", errors);

    const entryId = randomUUID();
    await atomic([
      db.insert(stockEntries).values({
        id: entryId,
        sectionId,
        businessDate,
        status: "OPENING_COMPLETED",
        openingStaffName: staffName,
        openingSubmittedAt: new Date(),
      }),
      db.insert(stockEntryItems).values(
        values.map((v) => ({
          stockEntryId: entryId,
          productId: v.productId,
          productName: v.productName,
          unit: v.unit,
          displayOrder: v.displayOrder,
          openingQuantity: toDbQuantity(v.opening),
        })),
      ),
      auditStatement({
        userId: session.userId,
        action: "OPENING_SUBMITTED",
        entityType: "stock_entry",
        entityId: entryId,
        newValue: {
          section: sectionName,
          businessDate,
          staffName,
          items: values.map((v) => ({ product: v.productName, opening: v.opening })),
        },
      }),
    ]);

    refresh();
    return { ok: true, message: "Opening stock submitted." };
  });
}

export async function submitClosing(input: CountInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStaff();
    const staffName = commonChecks(input);
    const businessDate = input.businessDate;

    const entry = await getEntry(session.section.id, businessDate);
    if (!entry) throw new UserError("Submit the opening stock before the closing stock.");
    if (entry.status === "COMPLETED") throw new UserError("Closing stock has already been submitted for today.");

    const errors: FieldErrors = {};
    const values = entry.items.map((item) => {
      const parsed = parseQuantity(input.quantities[item.productId]);
      const max = available(item.opening, item.adjustment);
      if (!parsed.ok) errors[item.productId] = parsed.error;
      else if (parsed.value > max) errors[item.productId] = `Cannot exceed available stock (${max})`;
      return { ...item, closing: parsed.ok ? parsed.value : 0 };
    });
    if (Object.keys(errors).length) throw new UserError("Please correct the highlighted quantities.", errors);

    // Unique marker of THIS submission; later statements only apply if our status flip won.
    const submittedAt = new Date();
    const won = sql`EXISTS (SELECT 1 FROM ${stockEntries} e WHERE e.id = ${entry.id} AND e.status = 'COMPLETED' AND e.closing_submitted_at = ${submittedAt.toISOString()}::timestamptz)`;
    const auditValue = JSON.stringify({
      section: session.section.name,
      businessDate,
      staffName,
      items: values.map((v) => ({ product: v.productName, closing: v.closing })),
    });

    const [flipped] = (await atomic([
      db
        .update(stockEntries)
        .set({ status: "COMPLETED", closingStaffName: staffName, closingSubmittedAt: submittedAt })
        .where(and(eq(stockEntries.id, entry.id), eq(stockEntries.status, "OPENING_COMPLETED")))
        .returning({ id: stockEntries.id }),
      db.execute(sql`
        UPDATE ${stockEntryItems} AS i
        SET closing_quantity = v.q, updated_at = now()
        FROM unnest(${pgArray(values.map((v) => v.id), "uuid")}, ${pgArray(values.map((v) => toDbQuantity(v.closing)), "numeric")}) AS v(id, q)
        WHERE i.id = v.id AND i.stock_entry_id = ${entry.id} AND ${won}
      `),
      db.execute(sql`
        INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, new_value)
        SELECT ${session.userId}::uuid, 'CLOSING_SUBMITTED', 'stock_entry', ${entry.id}, ${auditValue}::jsonb
        WHERE ${won}
      `),
    ])) as [{ id: string }[], unknown, unknown];

    if (flipped.length === 0) throw new UserError("Closing stock has already been submitted for today.");

    refresh();
    return { ok: true, message: "Closing stock submitted." };
  });
}
