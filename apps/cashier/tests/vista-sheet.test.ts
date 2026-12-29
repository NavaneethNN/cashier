import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { KITCHEN_ONLY_PRODUCTS, SHEET_GROUPS, VISTA_GROUPS, VISTA_PRODUCTS } from "../src/lib/vista-products";
import { closingTotals, fillVistaSheet, sheetLocation, stockRows, type StoredFigures, type VistaEntry, type VistaSheetKey } from "../src/lib/vista-sheet";
import { buildStockSheet, FIRST_ROW, stockSheetFileName } from "../src/lib/stock-sheet";

const sections = [
  { id: "s-gold", name: "Gold", slug: "gold" },
  { id: "s-lobby", name: "Lobby", slug: "lobby" },
  { id: "s-kitchen", name: "Kitchen", slug: "kitchen" },
  { id: "s-lounge", name: "Lounge", slug: "lounge" },
];
// Product ids for every sheet product, plus one product that is not on the sheet.
const idOf = (name: string) => `p-${name}`;
const productNames = new Map(VISTA_PRODUCTS.map((n) => [idOf(n), n]));

const entry = (sectionId: string, items: [string, number | null][], extra: Partial<VistaEntry> = {}): VistaEntry => ({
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

const fill = (key: VistaSheetKey, entries: VistaEntry[]) => fillVistaSheet({ key, date: "2026-12-08", sections, entries, productNames });
const closingOf = (sheet: ReturnType<typeof fill>, name: string) => sheet.rows.find((r) => r.name === name)!.physicalClosing;

/** The rows a sheet's download lists, in that sheet's order, as the app passes them (sheetRows). */
const layout = <T extends { name: string; group: string; slNo: number }>(key: keyof typeof SHEET_GROUPS, rows: T[]) => {
  let slNo = 0;
  return SHEET_GROUPS[key].flatMap((g) => g.products.map((name) => ({ ...rows.find((r) => r.name === name)!, group: g.title, slNo: ++slNo })));
};
const LOBBY = SHEET_GROUPS["lobby-lounge"].flatMap((g) => g.products);

test("sheet has the 48 products in Sl. No order, 5 of them Kitchen only", () => {
  assert.equal(VISTA_PRODUCTS.length, 48);
  assert.deepEqual(
    VISTA_GROUPS.map((g) => g.products.length),
    [6, 13, 24, 5],
  );
  assert.equal(new Set(VISTA_PRODUCTS.map((n) => n.toLowerCase())).size, 48);
  for (const name of KITCHEN_ONLY_PRODUCTS) assert.ok(VISTA_PRODUCTS.includes(name), name);
  const sheet = fill("kitchen", [entry("s-kitchen", [])]);
  assert.deepEqual(
    sheet.rows.map((r) => r.slNo),
    Array.from({ length: 48 }, (_, i) => i + 1),
  );
  assert.equal(sheet.rows[0].name, "VEG PUFF");
  assert.equal(sheet.rows[47].name, "MEDIUM COVER");
});

test("each sheet's layout: Gold and Lobby keep the 43, Kitchen follows its own paper sheet", () => {
  const names = (key: keyof typeof SHEET_GROUPS) => SHEET_GROUPS[key].flatMap((g) => g.products);
  for (const key of ["gold", "lobby-lounge"] as const) {
    assert.equal(names(key).length, 43);
    for (const name of KITCHEN_ONLY_PRODUCTS) assert.ok(!names(key).includes(name), `${key}: ${name}`);
  }
  assert.deepEqual(names("overall"), VISTA_PRODUCTS);
  assert.deepEqual(
    SHEET_GROUPS.kitchen.map((g) => [g.title, g.products]),
    [
      [
        "Packing Items",
        [
          "MILKSHAKE CUP",
          "PRINTED FRIES PLATE",
          "MOCKTAIL CUP",
          "PIZZA BOX",
          "PRINTED BURGER & S/W BOX",
          "PARATHA",
          "3 CP PLATE",
          "CHATPLATE",
          "PIZZA BASE",
          "SANDWICH SLICE BREAD",
          "NEW BUN SPL",
          "NACHOSPACK",
        ],
      ],
      ["HD", ["SWIGGY CONTAINER 500 ML", "SWIGGY 750 ML CONTAINER", "SWIGGY 100 ML CONTAINER", "SWIGGY 350 ML PET BOTTEL", "MEDIUM COVER"]],
    ],
  );
  // Every layout name is a sheet product.
  for (const key of Object.keys(SHEET_GROUPS) as (keyof typeof SHEET_GROUPS)[])
    for (const name of names(key)) assert.ok(VISTA_PRODUCTS.includes(name), `${key}: ${name}`);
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
  assert.equal(sheet.notCounted.length, 17, "only the Kitchen sheet's own 17 products, none counted here");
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

test("Lobby + Lounge: Lobby's counts are filled while Lounge is still counting", () => {
  const onlyLobby = fill("lobby-lounge", [
    entry("s-lobby", [
      ["VEG PUFF", 4],
      ["ICE CUP", 34],
    ]),
  ]);
  assert.equal(onlyLobby.ready, false);
  assert.deepEqual(onlyLobby.waitingFor, ["Lounge"]);
  assert.deepEqual(onlyLobby.counted, ["Lobby"]);
  assert.equal(closingOf(onlyLobby, "VEG PUFF"), 4, "the submitted count is in Physical Closing");
  assert.equal(closingOf(onlyLobby, "ICE CUP"), 34);
  assert.equal(closingOf(onlyLobby, "EGG PUFF"), null);
  assert.deepEqual(onlyLobby.staffNames, ["s-lobby-staff"]);
  assert.deepEqual(onlyLobby.notCounted, [], "not-counted products only once every section is in");
  assert.equal(sheetLocation("LOBBY", onlyLobby), "LOBBY (Lounge not counted yet)");

  const both = fill("lobby-lounge", [entry("s-lobby", [["VEG PUFF", 4]]), entry("s-lounge", [["VEG PUFF", 1]])]);
  assert.equal(closingOf(both, "VEG PUFF"), 5, "Lounge's count is added once it submits");
  assert.equal(sheetLocation("LOBBY", both), "LOBBY");
  assert.equal(sheetLocation("LOBBY", fill("lobby-lounge", [])), "LOBBY", "nothing counted: no note");

  const openingOnly = fill("lobby-lounge", [entry("s-lobby", [["VEG PUFF", 4]]), entry("s-lounge", [["VEG PUFF", null]], { status: "OPENING_COMPLETED" })]);
  assert.equal(openingOnly.ready, false);
  assert.deepEqual(openingOnly.waitingFor, ["Lounge"]);
  assert.equal(closingOf(openingOnly, "VEG PUFF"), 4, "an opening-only section adds nothing");
});

test("stock sheet: Lobby's counts land in Physical Closing (K) while Lounge is counting", async () => {
  const sheet = fill("lobby-lounge", [
    entry("s-lobby", [
      ["BROWINE", 42],
      ["ICE CUP", 34],
    ]),
  ]);
  const rows = stockRows(sheet, figures({ BROWINE: { opening: 32, received: 0, sales: 1, vistaClosing: 31 } }));
  const buffer = await buildStockSheet({
    sheetName: "Lobby",
    location: sheetLocation("LOBBY", sheet),
    date: "2026-12-12",
    staffNames: sheet.staffNames,
    rows,
  });
  const { map } = await cells(buffer);
  const v = (ref: string) => /<v>([^<]*)<\/v>/.exec(map.get(ref) ?? "")?.[1];
  const r = (name: string) => FIRST_ROW + VISTA_PRODUCTS.indexOf(name);
  assert.equal(v(`J${r("BROWINE")}`), "31", "Vista Closing");
  assert.equal(v(`K${r("BROWINE")}`), "42", "Physical Closing");
  assert.equal(v(`M${r("BROWINE")}`), "11", "Variance");
  assert.equal(v(`K${r("ICE CUP")}`), "34");
  for (const col of ["D", "E", "F", "G", "I", "J", "L", "N", "O", "P"]) assert.equal(v(`${col}${r("ICE CUP")}`), undefined, `${col} stays blank`);
  assert.match(map.get("K1")!, /s-lobby-staff/);
  assert.match(map.get("A2")!, /Stock Closing Sheet - LOBBY \(Lounge not counted yet\)/);
});

test("not closed by admin yet is flagged, still ready", () => {
  const sheet = fill("gold", [entry("s-gold", [["VEG PUFF", 1]], { closedAt: null })]);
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

const figures = (over: Record<string, Partial<StoredFigures>>): StoredFigures[] =>
  VISTA_PRODUCTS.map((name) =>
    over[name]
      ? { name, inReport: true, opening: 0, received: 0, sales: 0, wastage: 0, vistaClosing: 0, ...over[name] }
      : { name, inReport: false, opening: null, received: null, sales: null, wastage: null, vistaClosing: null },
  );

test("stock rows: Vista figures + physical, exact variance, remarks", () => {
  const sheet = fill("lobby-lounge", [
    entry("s-lobby", [
      ["COFFEE CUP 250 ML", 50.1],
      ["MONSTER", 40],
      ["SAMOSA", 3],
    ]),
    entry("s-lounge", [["COFFEE CUP 250 ML", 40.2]]),
  ]);
  const rows = stockRows(
    sheet,
    figures({
      "COFFEE CUP 250 ML": { opening: 37, received: 80, sales: 24, vistaClosing: 93 },
      MONSTER: { opening: 47, sales: 2, vistaClosing: 45 },
      "VEDICA BISLERI": { opening: 235, sales: 11, vistaClosing: 224 },
    }),
  );
  const row = (n: string) => rows.find((r) => r.name === n)!;
  assert.equal(row("COFFEE CUP 250 ML").physical, 90.3);
  assert.equal(row("COFFEE CUP 250 ML").variance, -2.7, "exact, not 90.30000000000001 - 93");
  assert.equal(row("MONSTER").variance, -5);
  assert.equal(row("VEDICA BISLERI").physical, null);
  assert.equal(row("VEDICA BISLERI").variance, null);
  assert.equal(row("VEDICA BISLERI").remark, null);
  assert.equal(row("VEDICA BISLERI").notCounted, true);
  assert.equal(row("SAMOSA").inReport, false);
  assert.equal(row("SAMOSA").variance, null, "no Vista figure, no variance");
  assert.equal(row("SAMOSA").remark, "Not in Vista report");
  assert.equal(row("EGG PUFF").remark, "Not in Vista report");
});

test("stock rows: without an upload only the physical closing; old uploads hold Vista Closing only", () => {
  const sheet = fill("gold", [entry("s-gold", [["VEG PUFF", 4]])]);
  const none = stockRows(sheet, null);
  assert.equal(none[0].physical, 4);
  assert.equal(none[0].vistaClosing, null);
  assert.equal(none[0].remark, null);
  const old = stockRows(sheet, [{ name: "VEG PUFF", vistaClosing: 6 }]);
  assert.equal(old[0].vistaClosing, 6);
  assert.equal(old[0].opening, null);
  assert.equal(old[0].variance, -2);
});

/** Cell XML of the generated sheet, by reference. */
async function cells(buffer: Buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
  const workbook = await zip.file("xl/workbook.xml")!.async("string");
  const map = new Map<string, string>();
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)) map.set(m[1], m[0]);
  return { map, xml, workbook };
}

test("stock sheet: expected format, values, formulas and their results", async () => {
  const sheet = fill("lobby-lounge", [
    entry("s-lobby", [
      ["COFFEE CUP 250 ML", 50.1],
      ["BROWINE", 46],
    ]),
    entry("s-lounge", [
      ["COFFEE CUP 250 ML", 40.2],
      ["SAMOSA", 3],
    ]),
  ]);
  const rows = layout(
    "lobby-lounge",
    stockRows(
      sheet,
      figures({
        "COFFEE CUP 250 ML": { opening: 37, received: 80, sales: 24, vistaClosing: 93 },
        BROWINE: { opening: 56, received: -10, sales: 0, vistaClosing: 46 },
        "SARAKKU MIX": { opening: 25.84, received: 12, sales: 4.46, vistaClosing: 33.38 },
        "ICE CUP": { opening: 44, sales: 2, wastage: 1, vistaClosing: 41 },
      }),
    ),
  );
  const buffer = await buildStockSheet({
    sheetName: "Lobby",
    location: "LOBBY",
    date: "2026-12-09",
    staffNames: sheet.staffNames,
    rows,
  });

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  assert.deepEqual(
    wb.worksheets.map((w) => w.name),
    ["Lobby"],
  );
  const ws = wb.getWorksheet("Lobby")!;
  assert.equal(ws.getCell("A1").value, "SHIFT");
  assert.equal(ws.getCell("F1").value, "DATE");
  assert.equal(ws.getCell("G1").value, "09-12-2026");
  assert.equal(ws.getCell("J1").value, "NAME");
  assert.equal(ws.getCell("K1").value, "s-lobby-staff, s-lounge-staff");
  assert.equal(ws.getCell("A2").value, "Stock Closing Sheet - LOBBY");
  assert.deepEqual(
    ["A3", "C3", "D3", "E3", "F3", "G3", "H3", "I3", "J3", "K3", "L3", "M3", "N3", "O3", "P3", "Q3"].map((r) => ws.getCell(r).value),
    [
      "Sl. No",
      "Item Description",
      "Opening Stock",
      "Received",
      "Complimentary",
      "Wastage",
      "Total",
      "Sales",
      "Vista Closing",
      "Physical Closing",
      "Prev. Shift Difference",
      "Variance",
      "Physical Opening",
      "Physical Variance",
      "Return to Store",
      "Remarks",
    ],
  );
  LOBBY.forEach((name, i) => {
    assert.equal(ws.getCell(`B${FIRST_ROW + i}`).value, i + 1);
    assert.equal(ws.getCell(`C${FIRST_ROW + i}`).value, name);
  });
  assert.equal(ws.getCell("A4").value, "Bakery Items");
  assert.equal(ws.getCell("A42").value, "HD");

  const { map, workbook } = await cells(buffer);
  const r = (name: string) => FIRST_ROW + LOBBY.indexOf(name);
  const v = (ref: string) => /<v>([^<]*)<\/v>/.exec(map.get(ref) ?? "")?.[1];
  const coffee = r("COFFEE CUP 250 ML");
  assert.equal(v(`D${coffee}`), "37");
  assert.equal(v(`E${coffee}`), "80");
  assert.equal(v(`I${coffee}`), "24");
  assert.equal(v(`J${coffee}`), "93");
  assert.equal(v(`K${coffee}`), "90.3");
  assert.match(map.get(`H${coffee}`)!, /<f>IF\(COUNTA\(D\d+:G\d+,I\d+\)=0/);
  assert.equal(v(`H${coffee}`), "117");
  assert.match(map.get(`M${coffee}`)!, /<f>IF\(K\d+="",""/);
  assert.equal(v(`M${coffee}`), "-2.7");

  const browine = r("BROWINE");
  assert.equal(v(`E${browine}`), "-10", "transfers out are negative");
  assert.equal(v(`H${browine}`), "46");
  assert.equal(v(`M${browine}`), "0");

  const milk = r("SARAKKU MIX");
  assert.equal(v(`H${milk}`), "37.84");
  assert.equal(v(`J${milk}`), "33.38");
  assert.equal(v(`K${milk}`), undefined, "not counted: blank");
  assert.match(map.get(`M${milk}`)!, /t="str"><f>[^<]+<\/f><v><\/v>/, "variance blank");

  const ice = r("ICE CUP");
  assert.equal(v(`G${ice}`), "1", "wastage");
  assert.equal(v(`E${ice}`), "0", "in the report: zero received is written as 0");

  const samosa = r("SAMOSA");
  assert.equal(v(`D${samosa}`), undefined);
  assert.equal(v(`E${samosa}`), undefined, "not in the report: blank, not 0");
  assert.equal(v(`G${samosa}`), undefined);
  assert.equal(v(`J${samosa}`), undefined);
  assert.equal(v(`K${samosa}`), "3");
  assert.equal(v(`M${samosa}`), "3", "the sheet's formula: K − blank J");
  assert.match(map.get(`Q${samosa}`)!, /Not in Vista report/);
  assert.match(map.get(`H${samosa}`)!, /t="str"/, "Total blank without figures");

  // Every product row keeps both formulas.
  for (let i = 0; i < LOBBY.length; i++) {
    assert.match(map.get(`H${FIRST_ROW + i}`)!, /<f>/);
    assert.match(map.get(`M${FIRST_ROW + i}`)!, /<f>/);
  }
  assert.equal(map.get(`C${FIRST_ROW + LOBBY.length}`), undefined, "no row after the last product");
  assert.match(workbook, /fullCalcOnLoad="1"/);
  assert.match(workbook, /'Lobby'!\$1:\$3/);
});

test("stock sheet: renames the tab and its print titles", async () => {
  const sheet = fill("gold", [entry("s-gold", [])]);
  const buffer = await buildStockSheet({
    sheetName: "Gold",
    location: "GOLD",
    date: "2026-12-09",
    staffNames: [],
    rows: layout("gold", stockRows(sheet, null)),
  });
  const { workbook, map } = await cells(buffer);
  assert.match(workbook, /name="Gold"/);
  assert.match(workbook, /'Gold'!\$1:\$3/);
  assert.doesNotMatch(workbook, /Lobby/);
  assert.match(map.get("A2")!, /Stock Closing Sheet - GOLD/);
  assert.match(map.get("K1")!, /^<c r="K1"[^>]*\/>$/, "no names: blank");
});

test("stock sheet: the Kitchen download follows the Kitchen paper sheet, with its own groups and formulas", async () => {
  const sheet = fill("kitchen", [
    entry("s-kitchen", [
      ["PARATHA", 137],
      ["MILKSHAKE CUP", 270],
      ["MEDIUM COVER", 20],
    ]),
  ]);
  const rows = layout(
    "kitchen",
    stockRows(
      sheet,
      figures({
        PARATHA: { opening: 79, received: 65, sales: 7, vistaClosing: 137 },
        "MILKSHAKE CUP": { opening: 280, received: 0, sales: 9, vistaClosing: 271 },
        "MEDIUM COVER": { opening: 20, sales: 0, vistaClosing: 20 },
      }),
    ),
  );
  assert.equal(rows.length, 17);
  const buffer = await buildStockSheet({ sheetName: "Kitchen", location: "KITCHEN", date: "2026-12-13", staffNames: [], rows });
  const { map, xml } = await cells(buffer);
  const v = (ref: string) => /<v>([^<]*)<\/v>/.exec(map.get(ref) ?? "")?.[1];
  const kitchen = SHEET_GROUPS.kitchen.flatMap((g) => g.products);
  kitchen.forEach((name, i) => {
    assert.match(map.get(`C${FIRST_ROW + i}`)!, new RegExp(name.replace(/[&]/g, "&amp;").replace(/[/]/g, "\\/")));
    assert.equal(v(`B${FIRST_ROW + i}`), String(i + 1));
    assert.match(map.get(`H${FIRST_ROW + i}`)!, new RegExp(`<f>IF\\(COUNTA\\(D${FIRST_ROW + i}:G${FIRST_ROW + i},I${FIRST_ROW + i}\\)=0`));
    assert.match(map.get(`M${FIRST_ROW + i}`)!, new RegExp(`<f>IF\\(K${FIRST_ROW + i}="",""`));
  });
  assert.equal(map.get(`C${FIRST_ROW + 17}`), undefined, "nothing after the 17 Kitchen rows");
  assert.match(map.get("A4")!, /Packing Items/);
  assert.match(map.get("A16")!, /HD/);
  assert.match(xml, /<mergeCell ref="A4:A15"\/>/);
  assert.match(xml, /<mergeCell ref="A16:A20"\/>/);
  assert.match(xml, /<dimension ref="A1:Q20"\/>/);
  assert.doesNotMatch(xml, /<rowBreaks/);

  const paratha = FIRST_ROW + kitchen.indexOf("PARATHA");
  assert.equal(v(`D${paratha}`), "79");
  assert.equal(v(`E${paratha}`), "65");
  assert.equal(v(`H${paratha}`), "144", "79 + 65");
  assert.equal(v(`I${paratha}`), "7");
  assert.equal(v(`J${paratha}`), "137");
  assert.equal(v(`K${paratha}`), "137");
  assert.equal(v(`M${paratha}`), "0");
  const milkshake = FIRST_ROW + kitchen.indexOf("MILKSHAKE CUP");
  assert.equal(v(`M${milkshake}`), "-1");
});

test("file name", () => {
  assert.equal(stockSheetFileName("Lobby + Lounge", "2026-12-08"), "Stock-Closing-Sheet_Lobby-Lounge_08-12-2026.xlsx");
});

test("wrongLocation refuses a report for another location, and a Kitchen report on the Lobby sheet", async () => {
  const { wrongLocation } = await import("../src/lib/vista-sheet");
  assert.equal(wrongLocation("gold", "KGL GOLD"), false);
  assert.equal(wrongLocation("gold", "LOBBY CANDY"), true);
  assert.equal(wrongLocation("lobby-lounge", "Lobby Candy Bar"), false);
  assert.equal(wrongLocation("lobby-lounge", "LOBBY KITCHEN"), true);
  assert.equal(wrongLocation("kitchen", "LOBBY KITCHEN"), false);
  assert.equal(wrongLocation("kitchen", "Main Store"), false);
  assert.equal(wrongLocation("lobby-lounge", null), false);
});

test("a section that counts no stock is never waited for, but a count it already has is kept", () => {
  const noLounge = sections.map((s) => (s.slug === "lounge" ? { ...s, countsStock: false } : s));
  const run = (entries: Parameters<typeof closingTotals>[0]["entries"]) =>
    closingTotals({ key: "lobby-lounge", sections: noLounge, entries, productNames: new Map() });
  const lounge = noLounge.find((s) => s.slug === "lounge")!;
  assert.deepEqual(run([]).waitingFor, [noLounge.find((s) => s.slug === "lobby")!.name]);
  const started = { sectionId: lounge.id, status: "OPENED", closedAt: null, closingStaffName: null, items: [] } as unknown as Parameters<
    typeof closingTotals
  >[0]["entries"][number];
  assert.ok(run([started]).waitingFor.includes(lounge.name));
});
