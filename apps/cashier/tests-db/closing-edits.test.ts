import assert from "node:assert/strict";
import { before, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { getBusinessDate } from "@kg/core/dates";
import { db } from "@kg/db";
import { productCategories, products, sectionProducts, stockEntries, stockEntryItems } from "@kg/db/schema";
import { addPerson, type Person, roster, section } from "@kg/testing/people";
import { ok } from "@kg/testing/results";
import { editCounts, submitClosing } from "@/actions/stock";
import { correctStockEntry } from "@/actions/admin-stock";
import { getEntrySummaries } from "@/lib/data/stock";

/* 30 Dec 2026: a closing edited after it was submitted shows who edited it last, and when. */

const today = getBusinessDate();
let sectionId: string;
let productId: string;
let asha: Person;
let ravi: Person;
let officer: Person;

const entryRow = async () => (await db.select().from(stockEntries).where(eq(stockEntries.sectionId, sectionId)))[0]!;
const summary = async () => (await getEntrySummaries(today, today, sectionId)).find((s) => s.shift === "MORNING")!;

/** Moves the submission a minute back, as if the edit came later (edits within seconds of it count as the submission). */
async function submittedAMinuteAgo() {
  await db.execute(sql`UPDATE ${stockEntries} SET closing_submitted_at = closing_submitted_at - interval '1 minute' WHERE section_id = ${sectionId}`);
}

before(async () => {
  sectionId = await section("edits", "Edits Floor", { countsStock: true });
  const [category] = await db.select({ id: productCategories.id }).from(productCategories).limit(1);
  const [product] = await db
    .insert(products)
    .values({ productName: "EDIT TEST PUFF", unit: "NOS", categoryId: category!.id, categoryOrder: 1 })
    .returning({ id: products.id });
  productId = product!.id;
  await db.insert(sectionProducts).values({ sectionId, productId, displayOrder: 1 });
  asha = await addPerson("Asha", "cre");
  ravi = await addPerson("Ravi", "cre");
  officer = await addPerson("Duty Officer", "super_admin");
  await roster(asha, today, sectionId);
  await roster(ravi, today, sectionId);
});

test("submitted, then edited by another staff member, then corrected by the office", async () => {
  await ok(asha.does(() => submitClosing({ sectionId, businessDate: today, shift: "MORNING", quantities: { [productId]: "8" } })));
  let s = await summary();
  assert.equal(s.closingStaffName, "Asha");
  assert.equal(s.lastEdit, null, "a fresh submission has no edit");

  await submittedAMinuteAgo();
  const version = (await entryRow()).updatedAt.toISOString();
  await ok(ravi.does(() => editCounts({ sectionId, businessDate: today, shift: "MORNING", version, opening: {}, closing: { [productId]: "7" } })));
  s = await summary();
  assert.equal(s.closingStaffName, "Asha", "the submitter stays");
  assert.equal(s.lastEdit?.by, "Ravi");
  assert.ok(s.lastEdit!.at > s.closingSubmittedAt!);

  const entry = await entryRow();
  const [item] = await db.select().from(stockEntryItems).where(eq(stockEntryItems.stockEntryId, entry.id));
  await ok(
    officer.does(() =>
      correctStockEntry({
        entryId: entry.id,
        version: entry.updatedAt.toISOString(),
        openingStaffName: "",
        closingStaffName: "Asha",
        reason: "Recounted the puffs",
        items: [{ itemId: item!.id, opening: "", adjustment: "0", closing: "6" }],
      }),
    ),
  );
  s = await summary();
  assert.equal(s.lastEdit?.by, "Duty Officer", "an office correction is the latest change");
});
