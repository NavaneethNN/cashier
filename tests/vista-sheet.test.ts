import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { VISTA_GROUPS, VISTA_PRODUCTS } from "../src/lib/vista-products";
import {
  fillVistaSheet,
  type VistaEntry,
  type VistaSheetKey,
} from "../src/lib/vista-sheet";
import {
  buildVistaWorkbook,
  FIRST_ITEM_ROW,
  HEADER_ROW,
  PHYSICAL_CLOSING_COL,
  VISTA_COLUMNS,
  vistaFileName,
} from "../src/lib/vista-excel";

const sections = [
  { id: "s-gold", name: "Gold", slug: "gold" },
  { id: "s-lobby", name: "Lobby", slug: "lobby" },
  { id: "s-kitchen", name: "Kitchen", slug: "kitchen" },
  { id: "s-lounge", name: "Lounge", slug: "lounge" },
];
// Product ids for every sheet product, plus one product that is not on the sheet.
const idOf = (name: string) => `p-${name}`;
const productNames = new Map(VISTA_PRODUCTS.map((n) => [idOf(n), n]));

const entry = (
  sectionId: string,
  items: [string, number | null][],
  extra: Partial<VistaEntry> = {},
): VistaEntry => ({
  sectionId,
  status: "COMPLETED",
  closingStaffName: `${sectionId}-staff`,
  closedAt: new Date(),
  items: items.map(([name, closing]) => ({
    productId: productNames.has(idOf(name)) ? idOf(name) : name,
    productName: name,
    closing,
  })),
  ...extra,
});

const fill = (key: VistaSheetKey, entries: VistaEntry[]) =>
  fillVistaSheet({ key, date: "2026-12-08", sections, entries, productNames });
const closingOf = (sheet: ReturnType<typeof fill>, name: string) =>
  sheet.rows.find((r) => r.name === name)!.physicalClosing;

test("sheet has the 43 products in Sl. No order", () => {
  assert.equal(VISTA_PRODUCTS.length, 43);
  assert.deepEqual(
    VISTA_GROUPS.map((g) => g.products.length),
    [6, 13, 19, 5],
  );
  assert.equal(new Set(VISTA_PRODUCTS.map((n) => n.toLowerCase())).size, 43);
  const sheet = fill("kitchen", [entry("s-kitchen", [])]);
  assert.deepEqual(
    sheet.rows.map((r) => r.slNo),
    Array.from({ length: 43 }, (_, i) => i + 1),
  );
  assert.equal(sheet.rows[0].name, "VEG PUFF");
  assert.equal(sheet.rows[42].name, "MEDIUM COVER");
});

test("single section: physical closing is the staff closing count", () => {
  const sheet = fill("kitchen", [
    entry("s-kitchen", [
      ["VEG PUFF", 12],
      ["SAMOSA", 0],
      ["MONSTER", 7.25],
    ]),
    entry("s-gold", [["VEG PUFF", 99]]),
  ]);
  assert.equal(sheet.ready, true);
  assert.equal(closingOf(sheet, "VEG PUFF"), 12);
  assert.equal(closingOf(sheet, "SAMOSA"), 0, "zero is a count, not blank");
  assert.equal(closingOf(sheet, "MONSTER"), 7.25);
  assert.equal(closingOf(sheet, "EGG PUFF"), null, "not counted stays blank");
  assert.equal(sheet.notCounted.length, 40);
  assert.deepEqual(sheet.staffNames, ["s-kitchen-staff"]);
});

test("Lobby + Lounge: counts are added exactly", () => {
  const sheet = fill("lobby-lounge", [
    entry("s-lobby", [
      ["VEG PUFF", 0.1],
      ["ICE CUP", 40],
      ["MEDIUM COVER", 5],
    ]),
    entry("s-lounge", [
      ["VEG PUFF", 0.2],
      ["ICE CUP", 2.005],
      ["PIZZA BOX", 3],
    ]),
  ]);
  assert.equal(sheet.ready, true);
  assert.equal(closingOf(sheet, "VEG PUFF"), 0.3, "0.1 + 0.2 is exactly 0.3");
  assert.equal(closingOf(sheet, "ICE CUP"), 42.005);
  assert.equal(closingOf(sheet, "MEDIUM COVER"), 5, "only Lobby counted it");
  assert.equal(closingOf(sheet, "PIZZA BOX"), 3, "only Lounge counted it");
  assert.deepEqual(sheet.staffNames, ["s-lobby-staff", "s-lounge-staff"]);
});

test("Lobby + Lounge waits for both closing counts", () => {
  const onlyLobby = fill("lobby-lounge", [entry("s-lobby", [["VEG PUFF", 4]])]);
  assert.equal(onlyLobby.ready, false);
  assert.deepEqual(onlyLobby.waitingFor, ["Lounge"]);
  assert.ok(
    onlyLobby.rows.every((r) => r.physicalClosing === null),
    "nothing filled until ready",
  );

  const openingOnly = fill("lobby-lounge", [
    entry("s-lobby", [["VEG PUFF", 4]]),
    entry("s-lounge", [["VEG PUFF", null]], { status: "OPENING_COMPLETED" }),
  ]);
  assert.equal(openingOnly.ready, false);
  assert.deepEqual(openingOnly.waitingFor, ["Lounge"]);
});

test("not closed by admin yet is flagged, still ready", () => {
  const sheet = fill("gold", [
    entry("s-gold", [["VEG PUFF", 1]], { closedAt: null }),
  ]);
  assert.equal(sheet.ready, true);
  assert.deepEqual(sheet.notClosed, ["Gold"]);
});

test("products not on the sheet are reported, not added to any row", () => {
  const sheet = fill("gold", [
    entry("s-gold", [
      ["Coca-Cola 250ml", 30],
      ["VEG PUFF", 2],
    ]),
  ]);
  assert.deepEqual(sheet.notOnSheet, ["Coca-Cola 250ml"]);
  assert.equal(closingOf(sheet, "VEG PUFF"), 2);
  const total = sheet.rows.reduce((t, r) => t + (r.physicalClosing ?? 0), 0);
  assert.equal(total, 2);
});

test("matches by product id, so a later rename of the counted name does not matter", () => {
  const e = entry("s-gold", [["VEG PUFF", 9]]);
  e.items[0].productName = "Veg Puff (old name)";
  assert.equal(closingOf(fill("gold", [e]), "VEG PUFF"), 9);
});

test("workbook: layout, values and nothing but Physical Closing filled", async () => {
  const kitchen = fill("kitchen", [
    entry("s-kitchen", [
      ["VEG PUFF", 12],
      ["SAMOSA", 0],
      ["ICE CUP", 1.5],
    ]),
  ]);
  const ll = fill("lobby-lounge", [
    entry("s-lobby", [["MEDIUM COVER", 5]]),
    entry("s-lounge", [["MEDIUM COVER", 6]]),
  ]);
  const buffer = await buildVistaWorkbook([kitchen, ll]);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  assert.deepEqual(
    wb.worksheets.map((w) => w.name),
    ["Kitchen", "Lobby + Lounge"],
  );

  const ws = wb.getWorksheet("Kitchen")!;
  assert.equal(ws.getCell("A1").value, "SHIFT");
  assert.equal(ws.getCell("G1").value, "DATE");
  assert.equal(
    (ws.getCell("H1").value as Date).toISOString().slice(0, 10),
    "2026-12-08",
  );
  assert.equal(ws.getCell("J1").value, "NAME");
  assert.equal(ws.getCell("K1").value, "s-kitchen-staff");
  assert.equal(ws.getCell("A2").value, "Stock Closing Sheet");
  assert.equal(ws.getCell(HEADER_ROW, 1).value, "Sl. No");
  assert.equal(ws.getCell(HEADER_ROW, 3).value, "Item Description");
  VISTA_COLUMNS.forEach((label, i) =>
    assert.equal(ws.getCell(HEADER_ROW, 4 + i).value, label),
  );
  assert.equal(
    ws.getCell(HEADER_ROW, PHYSICAL_CLOSING_COL).value,
    "Physical Closing",
  );

  // Every product row: Sl. No, exact name, and a value only in Physical Closing.
  VISTA_PRODUCTS.forEach((name, i) => {
    const r = FIRST_ITEM_ROW + i;
    assert.equal(ws.getCell(r, 2).value, i + 1);
    assert.equal(ws.getCell(r, 3).value, name);
    for (let c = 4; c < 4 + VISTA_COLUMNS.length; c++) {
      if (c === PHYSICAL_CLOSING_COL) continue;
      assert.equal(
        ws.getCell(r, c).value,
        null,
        `${name} column ${c} must be empty`,
      );
    }
  });
  const pc = (name: string) =>
    ws.getCell(
      FIRST_ITEM_ROW + VISTA_PRODUCTS.indexOf(name),
      PHYSICAL_CLOSING_COL,
    ).value;
  assert.equal(pc("VEG PUFF"), 12);
  assert.equal(pc("SAMOSA"), 0);
  assert.equal(pc("ICE CUP"), 1.5);
  assert.equal(pc("EGG PUFF"), null);
  assert.equal(ws.getCell(FIRST_ITEM_ROW, 1).value, "Bakery Items");
  assert.equal(ws.getCell(FIRST_ITEM_ROW + 6, 1).value, "MRP Items");
  assert.equal(ws.getCell(FIRST_ITEM_ROW + 19, 1).value, "Packing Items");
  assert.equal(ws.getCell(FIRST_ITEM_ROW + 38, 1).value, "HD");
  assert.equal(
    ws.getCell(FIRST_ITEM_ROW + 43, 3).value,
    null,
    "nothing after row 43",
  );

  const ws2 = wb.getWorksheet("Lobby + Lounge")!;
  assert.equal(
    ws2.getCell(FIRST_ITEM_ROW + 42, PHYSICAL_CLOSING_COL).value,
    11,
  );
  assert.equal(ws2.getCell("K1").value, "s-lobby-staff, s-lounge-staff");
});

test("workbook refuses a sheet that is not ready", async () => {
  const notReady = fill("lobby-lounge", [entry("s-lobby", [["VEG PUFF", 1]])]);
  await assert.rejects(buildVistaWorkbook([notReady]), /closing not submitted/);
});

test("file name", () => {
  const sheet = fill("lobby-lounge", []);
  assert.equal(
    vistaFileName("2026-12-08", [sheet]),
    "Stock-Closing-Sheet_08-12-2026_Lobby-Lounge.xlsx",
  );
  assert.equal(
    vistaFileName("2026-12-08", [sheet, sheet]),
    "Stock-Closing-Sheet_08-12-2026_All.xlsx",
  );
});
