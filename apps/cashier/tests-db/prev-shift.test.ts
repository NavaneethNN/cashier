import assert from "node:assert/strict";
import { before, test } from "node:test";
import { addDays, getBusinessDate } from "@kg/core/dates";
import { db } from "@kg/db";
import { productCategories, products, sectionProducts, stockEntries, stockEntryItems } from "@kg/db/schema";
import { addPerson, type Person, section } from "@kg/testing/people";
import { ok } from "@kg/testing/results";
import { adjustClosing, lockClosingSheet, setClosingCarry } from "@/actions/closing";
import { getClosingPeriod, saveVistaUploadUnlessLocked } from "@/lib/data/closing";
import type { UploadSheet } from "@/lib/data/vista";
import type { VistaPeriod } from "@/lib/vista-period";

/*
 * A shift nobody counted (29 Dec 2026: no Evening closing): someone with Edit on Stock Closing
 * types its physical closing, and the next shift's Prev. shift difference follows, also after
 * a later correction.
 */

const SHEETS: UploadSheet[] = ["gold", "lobby-lounge", "kitchen"];
const PRODUCT = "PREV PUFF";
let officer: Person;
let product: { id: string; name: string };
const sectionIds: Record<string, string> = {};
let day = addDays(getBusinessDate(), -200);

/** Vista says 10 are left at the end of the shift. */
const upload = (date: string, period: VistaPeriod, sheet: UploadSheet) =>
  saveVistaUploadUnlessLocked(
    {
      date,
      sheet,
      period,
      fileName: "report.xls",
      rows: [{ name: PRODUCT, inReport: true, opening: 20, received: 0, sales: 10, wastage: 0, vistaClosing: 10 }],
      userId: officer.id,
    },
    { userId: officer.id, action: "VISTA_UPLOADED", entityType: "closing_sheet" },
  );

async function count(date: string, shift: "MORNING" | "EVENING", slug: string, quantity: string) {
  const [entry] = await db
    .insert(stockEntries)
    .values({ sectionId: sectionIds[slug]!, businessDate: date, shift, status: "COMPLETED", closingStaffName: "Asha", closingSubmittedAt: new Date() })
    .returning({ id: stockEntries.id });
  await db
    .insert(stockEntryItems)
    .values({ stockEntryId: entry!.id, productId: product.id, productName: product.name, unit: "NOS", displayOrder: 1, closingQuantity: quantity });
}

/** A day whose Morning is counted (10 each) and reported, and whose Evening has its reports but no count. */
async function dayWithoutEvening(): Promise<string> {
  day = addDays(day, -5);
  for (const slug of Object.keys(sectionIds)) await count(day, "MORNING", slug, "10");
  for (const sheet of SHEETS) {
    await upload(day, "morning", sheet);
    await upload(day, "evening", sheet);
  }
  // The next day's Morning: counted and reported.
  const next = addDays(day, 1);
  for (const slug of Object.keys(sectionIds)) await count(next, "MORNING", slug, "10");
  for (const sheet of SHEETS) await upload(next, "morning", sheet);
  return day;
}

const typePhysical = (date: string, period: VistaPeriod, value: string | null) =>
  officer.does(() => adjustClosing({ date, period, sheet: "gold", product: PRODUCT, field: "physical", value }));
const goldRow = async (date: string, period: VistaPeriod) =>
  (await getClosingPeriod(date, period)).locations.find((l) => l.key === "gold")!.rows.find((r) => r.name === PRODUCT)!;

before(async () => {
  for (const [slug, name] of [
    ["gold", "Gold"],
    ["lobby", "Lobby"],
    ["lounge", "Lounge"],
    ["kitchen", "Kitchen"],
  ] as const)
    sectionIds[slug] = await section(slug, name);
  officer = await addPerson("Duty Officer", "super_admin");
  const [category] = await db.select({ id: productCategories.id }).from(productCategories).limit(1);
  const [row] = await db
    .insert(products)
    .values({ productName: PRODUCT, unit: "NOS", categoryId: category!.id, categoryOrder: 1 })
    .returning({ id: products.id, name: products.productName });
  product = row!;
  await db.insert(sectionProducts).values(Object.values(sectionIds).map((sectionId) => ({ sectionId, productId: product.id, displayOrder: 1 })));
});

test("an Evening nobody counted: its typed physical closing becomes the next Morning's Prev. shift difference", async () => {
  const date = await dayWithoutEvening();
  const next = addDays(date, 1);
  assert.equal((await goldRow(next, "morning")).prevShortage, null, "nothing to carry before it is entered");
  await ok(typePhysical(date, "evening", "7"));
  assert.equal((await goldRow(date, "evening")).physical, 7);
  assert.equal((await goldRow(next, "morning")).prevShortage, -3);
  // A correction later still reaches the next Morning.
  await ok(typePhysical(date, "evening", "12"));
  assert.equal((await goldRow(next, "morning")).prevShortage, 2);
});

test("a correction to a past shift reaches the next shift's Prev. shift difference even when that sheet is locked", async () => {
  const date = await dayWithoutEvening();
  const next = addDays(date, 1);
  await ok(typePhysical(date, "evening", "7"));
  for (const sheet of SHEETS) await ok(officer.does(() => lockClosingSheet({ date: next, period: "morning", sheet })));
  assert.equal((await goldRow(next, "morning")).prevShortage, -3);
  await ok(typePhysical(date, "evening", "9"));
  assert.equal((await goldRow(next, "morning")).prevShortage, -1);
});

test("with the checkbox on, a locked sheet's variance follows the corrected difference and says what it was", async () => {
  const date = await dayWithoutEvening();
  const next = addDays(date, 1);
  await ok(typePhysical(date, "evening", "7"));
  await ok(officer.does(() => setClosingCarry({ date: next, period: "morning", sheet: "gold", carry: true })));
  for (const sheet of SHEETS) await ok(officer.does(() => lockClosingSheet({ date: next, period: "morning", sheet })));
  const locked = await goldRow(next, "morning");
  // Morning counted 10, Vista 10: raw 0; less the Evening's −3 → +3.
  assert.deepEqual([locked.prevShortage, locked.variance, locked.flags.some((f) => f.startsWith("Prev. shift difference was"))], [-3, 3, false]);
  await ok(typePhysical(date, "evening", "10"));
  const after = await goldRow(next, "morning");
  assert.deepEqual([after.prevShortage, after.variance, after.physical], [null, 0, 10]);
  assert.ok(after.flags.includes("Prev. shift difference was -3 when the sheet was locked"));
  const overall = (await getClosingPeriod(next, "morning")).overall.rows.find((r) => r.name === PRODUCT)!;
  assert.equal(overall.prevShortage, null);
});

test("Edit on Stock Closing is enough to enter a shift's physical closing (the Store role)", async () => {
  const date = await dayWithoutEvening();
  const store = await addPerson("Store Person", "store");
  await ok(store.does(() => adjustClosing({ date, period: "evening", sheet: "gold", product: PRODUCT, field: "physical", value: "8" })));
  assert.equal((await goldRow(addDays(date, 1), "morning")).prevShortage, -2);
});
