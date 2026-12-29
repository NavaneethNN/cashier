import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { VISTA_PRODUCTS } from "../src/lib/vista-products";
import { continuityOf, matchReport, parseCostOfSalesReport, quantityMilli, ReportError } from "../src/lib/vista-report";
import { readXls, type CellValue, type Grid } from "../src/lib/xls-read";
import { readSpreadsheet, SpreadsheetError } from "../src/lib/xlsx-read";

/* ------------------------------------------------------------------ */
/* A tiny BIFF8 .xls writer, to test the reader without a real file    */
/* ------------------------------------------------------------------ */

const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const f64 = (n: number) => [...new Uint8Array(new Float64Array([n]).buffer)];
const rec = (type: number, data: number[]) => [...u16(type), ...u16(data.length), ...data];
const latin = (s: string) => [...s].map((c) => c.charCodeAt(0));
const wide = (s: string) => [...s].flatMap((c) => u16(c.charCodeAt(0)));

/** Wraps a Workbook stream in an OLE compound file (512-byte sectors, one FAT sector). */
function compoundFile(stream: number[]): Uint8Array {
  const size = Math.max(stream.length, 4096); // at the cutoff: a regular (not mini) stream
  const data = [...stream, ...new Array(size - stream.length).fill(0)];
  const n = Math.ceil(size / 512);
  const out = new Uint8Array(512 * (n + 3));
  const dv = new DataView(out.buffer);
  out.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  dv.setUint16(0x18, 0x3e, true);
  dv.setUint16(0x1a, 3, true);
  dv.setUint16(0x1c, 0xfffe, true);
  dv.setUint16(0x1e, 9, true);
  dv.setUint16(0x20, 6, true);
  dv.setUint32(0x2c, 1, true); // FAT sectors
  dv.setUint32(0x30, n, true); // first directory sector
  dv.setUint32(0x38, 4096, true);
  dv.setUint32(0x3c, 0xfffffffe, true);
  dv.setUint32(0x44, 0xfffffffe, true);
  for (let i = 0; i < 109; i++) dv.setUint32(0x4c + i * 4, i === 0 ? n + 1 : 0xffffffff, true);
  out.set(data, 512);
  // Directory: Root Entry, Workbook.
  const dir = 512 * (n + 1);
  const entry = (at: number, name: string, type: number, start: number, len: number) => {
    out.set(wide(name), at);
    dv.setUint16(at + 0x40, (name.length + 1) * 2, true);
    out[at + 0x42] = type;
    dv.setUint32(at + 0x44, 0xffffffff, true);
    dv.setUint32(at + 0x48, 0xffffffff, true);
    dv.setUint32(at + 0x4c, 0xffffffff, true);
    dv.setUint32(at + 0x74, start, true);
    dv.setUint32(at + 0x78, len, true);
  };
  entry(dir, "Root Entry", 5, 0xfffffffe, 0);
  entry(dir + 128, "Workbook", 2, 0, size);
  dv.setUint32(dir + 0x4c, 1, true); // root's child
  // FAT.
  const fat = 512 * (n + 2);
  for (let i = 0; i < 128; i++) {
    const v = i < n - 1 ? i + 1 : i === n - 1 || i === n ? 0xfffffffe : i === n + 1 ? 0xfffffffd : 0xffffffff;
    dv.setUint32(fat + i * 4, v, true);
  }
  return out;
}

/** RK value: an integer (×1 or ×100) or a 30-bit float. */
const rkInt = (n: number, div100 = false) => ((n << 2) | 2 | (div100 ? 1 : 0)) >>> 0;

function sampleXls(): Uint8Array {
  const bofGlobals = rec(0x0809, [...u16(0x0600), ...u16(0x0005), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const boundsheet = rec(0x0085, [...u32(0), 0, 0, 6, 0, ...latin("Sheet1")]);
  // SST: "LOBBY", "POPCORN", then "COFFEE CUP 250 ML" split across a CONTINUE in
  // the middle of its characters, the second half stored as UTF-16.
  const s1 = [...u16(5), 0, ...latin("LOBBY")];
  const s2 = [...u16(7), 0, ...latin("POPCORN")];
  const s3head = [...u16(17), 0, ...latin("COFFEE CUP")];
  const sst = rec(0x00fc, [...u32(3), ...u32(3), ...s1, ...s2, ...s3head]);
  const cont = rec(0x003c, [1, ...wide(" 250 ML")]);
  const sheetBof = rec(0x0809, [...u16(0x0600), ...u16(0x0010), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const labelsst = (r: number, c: number, i: number) => rec(0x00fd, [...u16(r), ...u16(c), 0, 0, ...u32(i)]);
  const label = (r: number, c: number, s: string) => rec(0x0204, [...u16(r), ...u16(c), 0, 0, ...u16(s.length), 0, ...latin(s)]);
  const number = (r: number, c: number, n: number) => rec(0x0203, [...u16(r), ...u16(c), 0, 0, ...f64(n)]);
  const rk = (r: number, c: number, v: number) => rec(0x027e, [...u16(r), ...u16(c), 0, 0, ...u32(v)]);
  const mulrk = (r: number, c: number, vs: number[]) => rec(0x00bd, [...u16(r), ...u16(c), ...vs.flatMap((v) => [0, 0, ...u32(v)]), ...u16(c + vs.length - 1)]);
  const formulaStr = (r: number, c: number, s: string) => [
    ...rec(0x0006, [...u16(r), ...u16(c), 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0, 0, 0]),
    ...rec(0x0207, [...u16(s.length), 0, ...latin(s)]),
  ];
  const sheet = [
    ...sheetBof,
    ...labelsst(0, 0, 0),
    ...labelsst(1, 0, 1),
    // Row 2: an item, figures as text (like Vista's export), one NUMBER and RKs.
    ...labelsst(2, 0, 2),
    ...label(2, 1, "37.00"),
    ...label(2, 2, "0.00"),
    ...number(2, 3, 80),
    ...rk(2, 4, rkInt(0)),
    ...rk(2, 5, rkInt(9300, true)), // 93.00
    ...mulrk(2, 6, [rkInt(0), rkInt(24), rkInt(24), rkInt(0), rkInt(0), rkInt(0), rkInt(0)]),
    ...mulrk(2, 13, Array(11).fill(rkInt(1))),
    ...formulaStr(3, 0, "text from a formula"),
    ...rec(0x000a, []),
  ];
  return compoundFile([...bofGlobals, ...boundsheet, ...sst, ...cont, ...rec(0x000a, []), ...sheet]);
}

test("xls reader: shared strings across CONTINUE, LABEL, NUMBER, RK, MULRK, formula text", () => {
  const [grid] = readXls(sampleXls());
  assert.equal(grid.name, "Sheet1");
  assert.equal(grid.rows[0][0], "LOBBY");
  assert.equal(grid.rows[1][0], "POPCORN");
  assert.deepEqual(grid.rows[2].slice(0, 13), ["COFFEE CUP 250 ML", "37.00", "0.00", 80, 0, 93, 0, 24, 24, 0, 0, 0, 0]);
  assert.equal(grid.rows[2][23], 1);
  assert.equal(grid.rows[3][0], "text from a formula");
});

test("xls reader: the synthetic report parses", async () => {
  const report = parseCostOfSalesReport(await readSpreadsheet(sampleXls()));
  assert.equal(report.location, "LOBBY");
  assert.equal(report.items.length, 1);
  const m = matchReport(report);
  const row = m.rows.find((r) => r.name === "COFFEE CUP 250 ML")!;
  assert.deepEqual(row, {
    name: "COFFEE CUP 250 ML",
    inReport: true,
    opening: 37,
    received: 80,
    receipt: 0,
    transfers: 80,
    adjustments: 0,
    sales: 24,
    wastage: 0,
    vistaClosing: 93,
  });
  assert.deepEqual(m.mismatched, []);
});

test("refuses files that are not spreadsheets, or broken ones", async () => {
  await assert.rejects(readSpreadsheet(new TextEncoder().encode("hello")), SpreadsheetError);
  const broken = sampleXls().slice(0, 600);
  await assert.rejects(readSpreadsheet(broken), SpreadsheetError);
  await assert.rejects(readSpreadsheet(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), SpreadsheetError);
});

/* ------------------------------------------------------------------ */
/* Report parsing                                                      */
/* ------------------------------------------------------------------ */

test("quantities are read exactly, in thousandths", () => {
  assert.equal(quantityMilli("140.80"), 140800);
  assert.equal(quantityMilli("-0.05"), -50);
  assert.equal(quantityMilli("16,440.00"), 16440000);
  assert.equal(quantityMilli("(12.5)"), -12500);
  assert.equal(quantityMilli("0.1235"), 124);
  assert.equal(quantityMilli(33.38), 33380);
  assert.equal(quantityMilli(""), null);
  assert.equal(quantityMilli("TOTAL"), null);
  assert.equal(quantityMilli(null), null);
});

/** One report item row: name, the 11 quantity figures A–K, sales L, then 11 cost figures. */
// Keys are Vista's report letters: (A) Opening … (F) Cost Move, (G) Usage, (I) Wastage, (J) S/Take, (K) Pre-Made, (L) Sales.
const item = (name: string, q: Partial<Record<"A" | "B" | "C" | "D" | "E" | "F" | "G" | "I" | "J" | "K" | "L", string>>): CellValue[] => {
  const g = q.G ?? "0.00";
  return [
    name,
    q.A ?? "0.00",
    q.B ?? "0.00",
    q.C ?? "0.00",
    q.D ?? "0.00",
    q.E ?? "0.00",
    q.F ?? "0.00",
    g,
    g,
    q.I ?? "0.00",
    q.J ?? "0.00",
    q.K ?? "0.00",
    q.L ?? "0.00",
    ...Array(11).fill("1.00"),
    "0.00",
    "0.00",
    "0.00",
    0,
  ];
};
const grid = (rows: CellValue[][]): Grid => ({ name: "Sheet1", rows });

test("report: items only (no group, subtotal, TOTAL or notes rows), location, printed time", () => {
  const report = parseCostOfSalesReport([
    grid([
      ["LOBBY"],
      ["MRP"],
      item("MONSTER", { A: "47.00", E: "45.00", G: "2.00", L: "2.00" }),
      item("ZERO COKE  TIN", { A: "29.00", E: "20.00", G: "9.00" }),
      ["29536.27", "0.00", "0.00", "0.00", "28782.70", "0.00", "753.57", "753.57", "0.00", "0.00", "0.00", "1507.12", "50.00", "50.00", 2.87],
      ["PACKING"],
      item(" ICE CUP", { A: "44.00", E: "41.00", G: "3.00", I: "1.00" }),
      ["TOTAL", "144305.91", "0.00", "2445.84", "0.00", "142460.74", "0.00", "4291.01", "4291.01", "0.00", "0.00", "0.00", "27560.97", "15.57", "15.57", 52.46],
      [],
      ["Calculations:", "E = Closing Stock Qty x Specified Cost"],
      ["Cost of Sales Report - Detail IN001 4.05 v.181126", "09-12-2026  19:05:28", "C:\\VISTA\\ReportFiles\\visCOSalesDet.rpt"],
    ]),
  ]);
  assert.equal(report.location, "LOBBY");
  assert.equal(report.printedAt, "09-12-2026 19:05:28");
  assert.equal(report.reportDate, null);
  assert.deepEqual(
    report.items.map((i) => i.name),
    ["MONSTER", "ZERO COKE TIN", "ICE CUP"],
  );

  const m = matchReport(report);
  assert.equal(m.rows.length, VISTA_PRODUCTS.length);
  assert.deepEqual(
    m.rows.map((r) => r.name),
    VISTA_PRODUCTS,
    "sheet order, sheet names",
  );
  const zero = m.rows.find((r) => r.name === "ZERO COKE TIN")!;
  assert.deepEqual([zero.opening, zero.received, zero.sales, zero.wastage, zero.vistaClosing], [29, 0, 9, 0, 20]);
  const ice = m.rows.find((r) => r.name === "ICE CUP")!;
  assert.deepEqual([ice.sales, ice.wastage, ice.vistaClosing], [2, 1, 41], "sales = usage − wastage");
  assert.equal(m.notInReport.length, VISTA_PRODUCTS.length - 3);
  assert.ok(m.notInReport.includes("SAMOSA"));
});

test("report: received = receipt + transfers + adjustments; header lines read when present", () => {
  const report = parseCostOfSalesReport([
    grid([
      ["From: Wednesday, 09-12-2026 06:00 AM  Until: Wednesday, 09-12-2026 06:10 PM  Stock Location: GOLD  Item Type: Concessions"],
      ["GOLD"],
      ["BAKERY ITEM"],
      item("BROWINE", { A: "56.00", B: "2.00", C: "-10.00", D: "-1.00", E: "47.00" }),
      item("COFFEE CUP 250 ML", { A: "37.00", C: "80.00", E: "93.00", G: "24.00" }),
    ]),
  ]);
  assert.equal(report.location, "GOLD");
  assert.equal(report.reportDate, "2026-12-09");
  assert.equal(report.reportPeriod, "09-12-2026 06:00 AM – 09-12-2026 06:10 PM");
  const m = matchReport(report);
  const b = m.rows.find((r) => r.name === "BROWINE")!;
  assert.equal(b.received, -9);
  assert.equal(b.vistaClosing, 47);
  assert.deepEqual(m.mismatched, []);
});

test("report: a name listed twice takes the stock record; the closing check is verified", () => {
  const report = parseCostOfSalesReport([
    grid([
      ["LOBBY"],
      ["BAKERY ITEM"],
      item("LOUNGE VEGPUFF", { C: "20.00", E: "1.00", G: "19.00" }),
      ["LOUNGE"],
      item("LOUNGE VEGPUFF", { L: "19.00" }),
      item("MONSTER", { A: "47.00", E: "40.00", G: "2.00" }),
    ]),
  ]);
  const m = matchReport(report);
  const puff = m.rows.find((r) => r.name === "LOUNGE VEGPUFF")!;
  assert.deepEqual([puff.opening, puff.received, puff.sales, puff.vistaClosing], [0, 20, 19, 1]);
  assert.deepEqual(m.mismatched, ["MONSTER"], "47 − 2 ≠ 40");
  assert.deepEqual(m.rows.find((r) => r.name === "MONSTER")!.flags, ["Vista figures do not add up to the closing"]);
});

test("report: two stock records for one name stop the upload and show both", () => {
  const report = parseCostOfSalesReport([
    grid([["LOBBY"], ["MRP"], item("MONSTER", { A: "47.00", E: "45.00", G: "2.00" }), ["LOUNGE"], item("MONSTER", { A: "3.00", E: "3.00" })]),
  ]);
  assert.throws(
    () => matchReport(report),
    (e: Error) => e instanceof ReportError && /MONSTER: row 3 \(opening 47, closing 45\) and row 5 \(opening 3, closing 3\)/.test(e.message),
  );
});

test("report: wastage is (I), sales = usage − wastage; flags per the guide", () => {
  const report = parseCostOfSalesReport([
    grid([
      ["LOBBY"],
      ["MRP"],
      // Usage 5 = 3 sold + 2 wasted; Items Pre-Made (K) is not wastage.
      item("VEG PUFF", { A: "10.00", C: "0.00", E: "5.00", G: "5.00", I: "2.00", K: "7.00" }),
      // Within 0.02: not flagged; negative opening and closing; stocktake adjust.
      item("SARAKKU MIX", { A: "1.00", E: "1.02" }),
      item("PRINTED BURGER & S/W BOX", { A: "-5.00", E: "-5.00" }),
      item("ICE CUP", { A: "44.00", E: "41.00", G: "3.00", J: "1.00" }),
      // Cost move (F) is added in the check.
      item("COFFEE 150", { A: "98.00", E: "97.00", G: "2.00", F: "1.00" }),
      item("MEDIUM COVER", { A: "28.00", E: "22.10", G: "6.00" }),
    ]),
  ]);
  const m = matchReport(report);
  const r = (n: string) => m.rows.find((x) => x.name === n)!;
  assert.deepEqual([r("VEG PUFF").opening, r("VEG PUFF").received, r("VEG PUFF").sales, r("VEG PUFF").wastage, r("VEG PUFF").vistaClosing], [10, 0, 3, 2, 5]);
  assert.deepEqual(m.mismatched, ["MEDIUM COVER"], "0.1 off; 0.02 is within tolerance; cost move counted");
  assert.deepEqual(m.negative, ["PRINTED BURGER & S/W BOX"]);
  assert.deepEqual(r("PRINTED BURGER & S/W BOX").flags, ["Negative opening and closing"]);
  assert.deepEqual(m.stocktake, ["ICE CUP"]);
  assert.deepEqual(r("ICE CUP").flags, ["Stocktake adjust 1"]);
  assert.equal(r("SARAKKU MIX").flags, undefined);
});

test("report: refuses a workbook without report figures, or with two", () => {
  assert.throws(() => parseCostOfSalesReport([grid([["Stock Closing Sheet"], ["Sl. No", "Item Description"]])]), ReportError);
  const g = grid([["LOBBY"], ["MRP"], item("MONSTER", { A: "1.00", E: "1.00" })]);
  assert.throws(() => parseCostOfSalesReport([g, { ...g, name: "Sheet2" }]), /More than one sheet/);
});

test("report from an .xlsx export reads the same", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Report");
  ws.addRow(["LOBBY"]);
  ws.addRow(["MRP"]);
  ws.addRow(item("MONSTER", { A: "47.00", E: "45.00", G: "2.00" }));
  ws.addRow(item("VEDICA BISLERI", { A: "235", E: "224", G: "11" }).map((v, i) => (i > 0 && typeof v === "string" ? Number(v) : v)));
  const buffer = new Uint8Array(await wb.xlsx.writeBuffer());
  const m = matchReport(parseCostOfSalesReport(await readSpreadsheet(buffer)));
  const v = m.rows.find((r) => r.name === "VEDICA BISLERI")!;
  assert.deepEqual([v.opening, v.sales, v.vistaClosing], [235, 11, 224]);
  assert.equal(m.rows.find((r) => r.name === "MONSTER")!.vistaClosing, 45);
});

// The real Vista export, when it is present locally (it is not committed).
const SAMPLE = join(__dirname, "../../..", "Vista_excel_sheet_input.xls");
// The closing guide's acceptance table: [product, opening, received, sales, wastage, vista closing]; null = not in report.
const GUIDE: [string, ...(number | null)[]][] = [
  ["VEG PUFF", 0, 10, 1, 0, 9],
  ["EGG PUFF", 0, 10, 5, 0, 5],
  ["SAMOSA", null],
  ["LOUNGE VEGPUFF", 0, 20, 19, 0, 1],
  ["PANEER PUFF", 0, 15, 1, 0, 14],
  ["BROWINE", 56, -10, 0, 0, 46],
  ["COCONATA DRINK", 87, 0, 0, 0, 87],
  ["MONSTER ULTRA", 65, 0, 3, 0, 62],
  ["MONSTER", 47, 0, 2, 0, 45],
  ["ZERO COKE TIN", 29, 0, 9, 0, 20],
  ["TENDER COCUNUT", 80, 0, 0, 0, 80],
  ["THUMS UP TIN", 71, 0, 0, 0, 71],
  ["ZERO-1 PANNER ROSE", null],
  ["ZERO-1 LEMON ROSE", null],
  ["ZERO-1 JEERA ROSE", null],
  ["SARAKKU MIX", 44, 0, 0, 0, 44],
  ["BANANA CHIP", 42, 0, 0, 0, 42],
  ["PEANUT KADLEAI", 48, 0, 0, 0, 48],
  ["VEDICA BISLERI", 235, 0, 11, 0, 224],
  ["MILKSHAKE CUP", null],
  ["COFFEE CUP 250 ML", 37, 80, 24, 0, 93],
  ["PRINTED FRIES PLATE", null],
  ["MOCKTAIL CUP", null],
  ["PIZZA BOX", null],
  ["PRINTED BURGER & S/W BOX", -5, 0, 0, 0, -5],
  ["MINI LOUNGE POPCORN", 37, 0, 22, 0, 15],
  ["PRINTED BOAT BOX", 74, 50, 29, 0, 95],
  ["3 CP PLATE", null],
  ["NEW SMALL POPCORN BOX", 79, 0, 13, 0, 66],
  ["NEW LARGE POPCORN BOX", 87, 0, 2, 0, 85],
  ["NEW REGULAR POPCORN BOX", 110, 0, 21, 0, 89],
  ["COFFEE 150", 98, 0, 2, 0, 96],
  ["CHATPLATE", null],
  ["900ML CUP", 25, 0, 0, 0, 25],
  ["450ML COKE CUP", 10, 50, 5, 0, 55],
  ["650ML COKE CUP", 56, 0, 5, 0, 51],
  ["300ML COKE CUP", 149, 100, 57, 0, 192],
  ["ICE CUP", 44, 0, 3, 0, 41],
  ["SWIGGY CONTAINER 500 ML", null],
  ["SWIGGY 750 ML CONTAINER", null],
  ["SWIGGY 100 ML CONTAINER", null],
  ["SWIGGY 350 ML PET BOTTEL", null],
  ["MEDIUM COVER", 28, 0, 6, 0, 22],
];

test("the closing guide's acceptance test on the sample export (local only)", { skip: !existsSync(SAMPLE) }, async () => {
  const report = parseCostOfSalesReport(await readSpreadsheet(new Uint8Array(readFileSync(SAMPLE))));
  assert.equal(report.location, "LOBBY");
  const m = matchReport(report);
  assert.deepEqual(
    m.rows.map((r) => r.name),
    GUIDE.map((g) => g[0]),
    "template rows 4–46 in order",
  );
  for (const [name, ...want] of GUIDE) {
    const r = m.rows.find((x) => x.name === name)!;
    const got = want[0] === null ? [r.inReport] : [r.opening, r.received, r.sales, r.wastage, r.vistaClosing];
    assert.deepEqual(got, want[0] === null ? [false] : want, name);
  }
  assert.equal(m.rows.filter((r) => r.inReport).length, 29, "29 filled");
  assert.equal(m.notInReport.length, 14, "14 not in report");
  assert.deepEqual(m.mismatched, []);
  assert.deepEqual(m.negative, ["PRINTED BURGER & S/W BOX"]);
  assert.deepEqual(m.stocktake, []);
});

test("report continuity: the opening must be the previous shift's Vista closing, and a shift has sales", () => {
  // Gold, 15 Dec: the evening report started after the evening's sales.
  const morning = [
    { name: "VEDICA BISLERI", vistaClosing: 178 },
    { name: "ZERO COKE TIN", vistaClosing: 43 },
    { name: "MONSTER", vistaClosing: 71 },
    { name: "VEG PUFF", vistaClosing: null },
  ];
  const lateEvening = [
    { name: "VEDICA BISLERI", inReport: true, opening: 163, sales: 0 },
    { name: "ZERO COKE TIN", inReport: true, opening: 36, sales: 0 },
    { name: "MONSTER", inReport: true, opening: 71, sales: 0 },
    { name: "VEG PUFF", inReport: false, opening: null, sales: null },
  ];
  assert.deepEqual(continuityOf(lateEvening, morning), { noSales: true, openingDiffers: ["VEDICA BISLERI", "ZERO COKE TIN"] });
  // The right period: opening = morning closing, some sales.
  const evening = [
    { name: "VEDICA BISLERI", inReport: true, opening: 178, sales: 15 },
    { name: "zero  coke tin", inReport: true, opening: 43.0, sales: 7 },
    { name: "MONSTER", inReport: true, opening: 71, sales: 0 },
  ];
  assert.deepEqual(continuityOf(evening, morning), { noSales: false, openingDiffers: [] });
  // No previous upload: only the sales check.
  assert.deepEqual(continuityOf(lateEvening, null), { noSales: true, openingDiffers: [] });
  assert.deepEqual(continuityOf([], morning), { noSales: false, openingDiffers: [] });
});
