import assert from "node:assert/strict";
import { before, test } from "node:test";
import { and, eq, inArray } from "drizzle-orm";
import type { ActionResult } from "@kg/core/action";
import { addDays, getBusinessDate } from "@kg/core/dates";
import { db } from "@kg/db";
import { auditLogs, closingSheets, productCategories, products, sectionProducts, stockEntries, stockEntryItems } from "@kg/db/schema";
import { meanwhile } from "@kg/testing/meanwhile";
import { addPerson, type Person, section } from "@kg/testing/people";
import { adjustClosing, lockClosingSheet, setClosingCarry, unlockClosingSheet } from "@/actions/closing";
import { adjustmentKey } from "@/lib/closing-sheet";
import { getClosingPeriod, saveVistaUploadUnlessLocked } from "@/lib/data/closing";
import type { UploadSheet } from "@/lib/data/vista";

/* Locking a stock closing sheet: what it needs, what it keeps, and several people at once. Each test has its own date. */

const SHEETS: UploadSheet[] = ["gold", "lobby-lounge", "kitchen"];
const PRODUCT = "TEST PUFF";
let officer: Person;
let other: Person;
let product: { id: string; name: string };
const sectionIds: Record<string, string> = {};
let day = getBusinessDate();

const ok = async (result: Promise<ActionResult<unknown>>) => {
  const r = await result;
  assert.ok(r.ok, r.ok ? "" : r.error);
};
const refused = async (result: Promise<ActionResult<unknown>>, why: RegExp) => {
  const r = await result;
  assert.equal(r.ok, false, "it should have been refused");
  if (!r.ok) assert.match(r.error, why);
};

/** Vista says 10 are left. */
const upload = (date: string, sheet: UploadSheet) =>
  saveVistaUploadUnlessLocked(
    {
      date,
      sheet,
      period: "morning",
      fileName: "report.xls",
      rows: [{ name: PRODUCT, inReport: true, opening: 20, received: 0, sales: 10, wastage: 0, vistaClosing: 10 }],
      userId: officer.id,
    },
    { userId: officer.id, action: "VISTA_UPLOADED", entityType: "closing_sheet" },
  );

async function count(date: string, slug: string, quantity: string) {
  const [entry] = await db
    .insert(stockEntries)
    .values({
      sectionId: sectionIds[slug]!,
      businessDate: date,
      shift: "MORNING",
      status: "COMPLETED",
      closingStaffName: "Asha",
      closingSubmittedAt: new Date(),
    })
    .returning({ id: stockEntries.id });
  await db
    .insert(stockEntryItems)
    .values({ stockEntryId: entry!.id, productId: product.id, productName: product.name, unit: "NOS", displayOrder: 1, closingQuantity: quantity });
}

/** A new date with every section counted and every report in. */
async function readyDay(): Promise<string> {
  day = addDays(day, -5);
  for (const slug of Object.keys(sectionIds)) await count(day, slug, "8");
  for (const sheet of SHEETS) await upload(day, sheet);
  return day;
}

const lock = (date: string, sheet: UploadSheet, by = officer) => by.does(() => lockClosingSheet({ date, period: "morning", sheet }));
const adjust = (date: string, sheet: UploadSheet, value: string | null) =>
  officer.does(() => adjustClosing({ date, period: "morning", sheet, product: PRODUCT, field: "physical", value }));
const sheetsOf = (date: string) => db.select().from(closingSheets).where(eq(closingSheets.businessDate, date));
const rowOf = async (date: string, sheet: UploadSheet) =>
  (await getClosingPeriod(date, "morning")).locations.find((l) => l.key === sheet)!.rows.find((r) => r.name === PRODUCT)!;

before(async () => {
  for (const [slug, name] of [
    ["gold", "Gold"],
    ["lobby", "Lobby"],
    ["lounge", "Lounge"],
    ["kitchen", "Kitchen"],
  ] as const)
    sectionIds[slug] = await section(slug, name);
  officer = await addPerson("Duty Officer", "super_admin");
  other = await addPerson("Second Officer", "super_admin");
  const [category] = await db.select({ id: productCategories.id }).from(productCategories).limit(1);
  const [row] = await db
    .insert(products)
    .values({ productName: PRODUCT, unit: "NOS", categoryId: category!.id, categoryOrder: 1 })
    .returning({ id: products.id, name: products.productName });
  product = row!;
  await db.insert(sectionProducts).values(Object.values(sectionIds).map((sectionId) => ({ sectionId, productId: product.id, displayOrder: 1 })));
});

test("a sheet needs its count and its Vista report", async () => {
  day = addDays(day, -5);
  await refused(lock(day, "gold"), /Upload the/);
  await upload(day, "gold");
  await refused(lock(day, "gold"), /Waiting for the Gold closing count/);
  await count(day, "gold", "8");
  await ok(lock(day, "gold"));
});

test("a locked sheet keeps its figures, and closes the staff's counts", async () => {
  const date = await readyDay();
  await ok(adjust(date, "gold", "9"));
  assert.equal((await rowOf(date, "gold")).variance, -1);
  await ok(lock(date, "gold"));

  await refused(adjust(date, "gold", "3"), /is locked/);
  await refused(
    officer.does(() => setClosingCarry({ date, period: "morning", sheet: "gold", carry: true })),
    /is locked/,
  );
  assert.equal(await upload(date, "gold"), "locked");
  // Even if a count is changed behind the app's back, the locked sheet reads the same.
  const entries = await db.select().from(stockEntries).where(eq(stockEntries.businessDate, date));
  await db
    .update(stockEntryItems)
    .set({ closingQuantity: "1" })
    .where(
      inArray(
        stockEntryItems.stockEntryId,
        entries.map((e) => e.id),
      ),
    );
  assert.equal((await rowOf(date, "gold")).variance, -1);
  assert.deepEqual(
    entries.filter((e) => e.closedAt).map((e) => e.sectionId),
    [sectionIds.gold],
  );
});

test("all three sheets locked at the same moment", async () => {
  const date = await readyDay();
  const results = await Promise.all(SHEETS.map((sheet) => lock(date, sheet)));
  assert.deepEqual(
    results.map((r) => (r.ok ? "locked" : r.error)),
    ["locked", "locked", "locked"],
  );
  assert.equal((await sheetsOf(date)).filter((s) => s.lockedAt && s.snapshot).length, 3);
});

test("two officers lock the same sheet: it is locked once", async () => {
  const date = await readyDay();
  const results = await Promise.all([lock(date, "gold"), lock(date, "gold", other)]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  const [sheet] = await sheetsOf(date);
  const locks = await db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, sheet!.id), eq(auditLogs.action, "CLOSING_LOCKED")));
  assert.equal(locks.length, 1);
});

test("a figure changed while the sheet is being locked is never lost", async () => {
  const date = await readyDay();
  const [locked, adjusted] = await Promise.all([lock(date, "gold"), adjust(date, "gold", "4")]);
  assert.ok(locked.ok || adjusted.ok);
  // Whatever came first, a change that was accepted is what the sheet shows.
  assert.equal((await rowOf(date, "gold")).variance, adjusted.ok ? -6 : -2);
});

test("a figure saved just as the sheet gets locked is refused, not dropped", async () => {
  const date = await readyDay();
  await ok(adjust(date, "gold", "9"));
  const result = meanwhile(
    (tx) => tx.update(closingSheets).set({ lockedAt: new Date(), snapshot: {} }).where(eq(closingSheets.businessDate, date)),
    () => adjust(date, "gold", "4"),
  );
  await refused(result, /is locked/);
});

test("each change to a figure is in the audit log once, and a refused one is not", async () => {
  const date = await readyDay();
  await ok(adjust(date, "gold", "9"));
  await ok(adjust(date, "gold", "9")); // the same figure again changes nothing
  await ok(adjust(date, "gold", ""));
  await ok(adjust(date, "gold", null));
  await ok(lock(date, "gold"));
  await refused(adjust(date, "gold", "3"), /is locked/);

  const [sheet] = await sheetsOf(date);
  assert.deepEqual(sheet!.adjustments, {});
  const logs = await db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, sheet!.id), eq(auditLogs.action, "CLOSING_ADJUSTED")))
    .orderBy(auditLogs.createdAt);
  assert.deepEqual(
    logs.map((l) => [(l.oldValue as { physical: unknown }).physical, (l.newValue as { physical: unknown }).physical]),
    [
      ["staff count", 9],
      [9, null],
      [null, "staff count"],
    ],
  );
  assert.equal(logs[0]!.userId, officer.id);
  assert.deepEqual(logs[0]!.newValue, { businessDate: date, period: "Morning shift", sheet: "Gold", product: PRODUCT, physical: 9 });
});

test("two figures of a sheet changed at the same moment are both kept", async () => {
  const date = await readyDay();
  const change = (field: "physical" | "sales", value: string) =>
    officer.does(() => adjustClosing({ date, period: "morning", sheet: "gold", product: PRODUCT, field, value }));
  await Promise.all([ok(change("physical", "9")), ok(change("sales", "11"))]);
  const [sheet] = await sheetsOf(date);
  assert.deepEqual(sheet!.adjustments, { [adjustmentKey("physical", PRODUCT)]: 9, [adjustmentKey("sales", PRODUCT)]: 11 });
});

test("unlocking lets the sheet be changed again", async () => {
  const date = await readyDay();
  await ok(lock(date, "gold"));
  await ok(officer.does(() => unlockClosingSheet({ date, period: "morning", sheet: "gold" })));
  await ok(adjust(date, "gold", "10"));
  assert.equal((await rowOf(date, "gold")).variance, 0);
  await refused(
    officer.does(() => unlockClosingSheet({ date, period: "morning", sheet: "gold" })),
    /not locked/,
  );
});

test("only roles that lock stock can", async () => {
  const date = await readyDay();
  const staff = await addPerson("Asha", "cre");
  await refused(lock(date, "gold", staff), /cannot lock/);
});
