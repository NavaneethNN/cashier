import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { allowedCountShifts, countShiftRefusal, defaultCountShift, parseShiftParam, shiftParam } from "../src/lib/count-shift";
import { buildStockSheet } from "../src/lib/stock-sheet";
import { VISTA_PRODUCTS } from "../src/lib/vista-products";
import { combineFigures, periodInfo, VISTA_PERIODS } from "../src/lib/vista-period";
import { fillVistaSheet, stockRows, type VistaEntry } from "../src/lib/vista-sheet";

// 10:00 and 19:30 and 01:00 in Asia/Kolkata (UTC+5:30).
const at = (iso: string) => new Date(iso);
const MORNING_TIME = at("2026-12-10T04:30:00Z");
const EVENING_TIME = at("2026-12-10T14:00:00Z");
const NIGHT_TIME = at("2026-12-10T19:30:00Z");

test("count shift: the roster's morning or evening shift wins", () => {
  assert.equal(defaultCountShift("MORNING", NIGHT_TIME), "MORNING");
  assert.equal(defaultCountShift("EVENING", MORNING_TIME), "EVENING");
});

test("count shift: mid shift fills the morning closing only, at any time of day", () => {
  assert.equal(defaultCountShift("MID", MORNING_TIME), "MORNING");
  // 6:05 PM: Muquit's 15 Dec Lobby count went to the evening closing under the old time-of-day rule.
  assert.equal(defaultCountShift("MID", at("2026-12-15T12:35:00Z")), "MORNING");
  assert.equal(defaultCountShift("MID", NIGHT_TIME), "MORNING");
  assert.deepEqual(allowedCountShifts("MID"), ["MORNING"]);
  assert.equal(countShiftRefusal("MID", "MORNING"), null);
  assert.match(countShiftRefusal("MID", "EVENING") ?? "", /morning closing only/);
});

test("count shift: morning shift fills the morning closing only", () => {
  // 24 Dec: Jithendiraa (Morning, Lobby) was shown the Evening tab after his morning submit.
  assert.deepEqual(allowedCountShifts("MORNING"), ["MORNING"]);
  assert.equal(countShiftRefusal("MORNING", "MORNING"), null);
  assert.match(countShiftRefusal("MORNING", "EVENING") ?? "", /^Morning shift fills the morning closing only/);
  assert.match(countShiftRefusal("MID", "EVENING") ?? "", /^Mid shift/);
});

test("count shift: evening shift, or no roster, may fill either closing", () => {
  for (const worksAs of ["EVENING", null, undefined]) {
    assert.deepEqual(allowedCountShifts(worksAs), ["MORNING", "EVENING"]);
    assert.equal(countShiftRefusal(worksAs, "EVENING"), null);
    assert.equal(countShiftRefusal(worksAs, "MORNING"), null);
  }
});

test("count shift: no roster goes by the time of day", () => {
  assert.equal(defaultCountShift(undefined, MORNING_TIME), "MORNING");
  assert.equal(defaultCountShift(null, EVENING_TIME), "EVENING");
  assert.equal(defaultCountShift("WEEK_OFF", NIGHT_TIME), "EVENING");
});

test("count shift: the early hours are the evening until the business day's 6 AM cut-over", () => {
  // 03:00, 05:00 and 06:00 in Asia/Kolkata.
  assert.equal(defaultCountShift(null, at("2026-12-10T21:30:00Z")), "EVENING");
  assert.equal(defaultCountShift(null, at("2026-12-10T23:30:00Z")), "EVENING");
  assert.equal(defaultCountShift(null, at("2026-12-11T00:30:00Z")), "MORNING");
});

test("count shift: URL values", () => {
  assert.equal(parseShiftParam("morning"), "MORNING");
  assert.equal(parseShiftParam("evening"), "EVENING");
  assert.equal(parseShiftParam("MID"), null);
  assert.equal(parseShiftParam(undefined), null);
  assert.equal(shiftParam("EVENING"), "evening");
});

test("periods: morning uses the morning closing; evening and full day the evening closing", () => {
  assert.deepEqual(
    VISTA_PERIODS.map((p) => [p.key, p.shift, p.title]),
    [
      ["morning", "MORNING", "Morning shift"],
      ["evening", "EVENING", "Evening shift"],
      ["day", "EVENING", "Full day (overall)"],
    ],
  );
  assert.equal(periodInfo("day").label, "Full Day");
});

test("combine: the Gold and Lobby + Lounge reports add up exactly", () => {
  const combined = combineFigures([
    [
      { name: "SARAKKU MIX", inReport: true, opening: 25.84, received: 12, sales: 4.46, wastage: null, vistaClosing: 33.38 },
      { name: "VEG PUFF", inReport: true, opening: 10, received: 0, sales: 4, wastage: 1, vistaClosing: 5 },
      { name: "ICE CUP", inReport: false, opening: null, received: null, sales: null, wastage: null, vistaClosing: null },
    ],
    [
      { name: "sarakku  mix", inReport: true, opening: 0.16, received: 0, sales: 0.04, wastage: 0.1, vistaClosing: 0.02 },
      { name: "VEG PUFF", inReport: false, opening: null, received: null, sales: null, wastage: null, vistaClosing: null },
      { name: "ICE CUP", inReport: false, opening: null, received: null, sales: null, wastage: null, vistaClosing: null },
    ],
  ]);
  const by = (n: string) => combined.find((c) => c.name === n)!;
  assert.deepEqual(by("SARAKKU MIX"), {
    name: "SARAKKU MIX",
    inReport: true,
    opening: 26,
    received: 12,
    sales: 4.5,
    wastage: 0.1,
    vistaClosing: 33.4,
  });
  // Only in Gold's report: Gold's figures.
  assert.equal(by("VEG PUFF").vistaClosing, 5);
  assert.equal(by("VEG PUFF").inReport, true);
  // In neither report.
  assert.equal(by("ICE CUP").inReport, false);
  assert.equal(combined.length, 3);
});

test("combined sheet: physical adds only the given sections (Gold + Lobby + Lounge here)", async () => {
  const sections = [
    { id: "g", name: "Gold", slug: "gold" },
    { id: "lb", name: "Lobby", slug: "lobby" },
    { id: "ln", name: "Lounge", slug: "lounge" },
    { id: "k", name: "Kitchen", slug: "kitchen" },
  ];
  const productNames = new Map(VISTA_PRODUCTS.map((n) => [`p-${n}`, n]));
  const entry = (sectionId: string, closing: number): VistaEntry => ({
    sectionId,
    status: "COMPLETED",
    closingStaffName: `${sectionId}-staff`,
    closedAt: null,
    items: [{ productId: "p-VEG PUFF", productName: "VEG PUFF", closing }],
  });
  const sheet = fillVistaSheet({
    key: "gold",
    slugs: ["gold", "lobby", "lounge"],
    title: "Morning shift",
    date: "2026-12-10",
    sections,
    entries: [entry("g", 1.5), entry("lb", 2), entry("ln", 0.25), entry("k", 100)],
    productNames,
  });
  assert.equal(sheet.title, "Morning shift");
  assert.equal(sheet.ready, true);
  assert.deepEqual(sheet.notClosed, ["Gold", "Lobby", "Lounge"]);
  const rows = stockRows(
    sheet,
    combineFigures([[{ name: "VEG PUFF", inReport: true, opening: 4, received: 0, sales: 0, wastage: 0, vistaClosing: 4 }]]),
  );
  const puff = rows.find((r) => r.name === "VEG PUFF")!;
  assert.equal(puff.physical, 3.75);
  assert.equal(puff.variance, -0.25);

  const buffer = await buildStockSheet({
    sheetName: "Morning",
    location: "GOLD + LOBBY + LOUNGE",
    shift: "Morning",
    date: "2026-12-10",
    staffNames: sheet.staffNames,
    rows,
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("Morning")!;
  assert.equal(ws.getCell("A1").value, "SHIFT");
  assert.equal(ws.getCell("C1").value, "Morning");
  assert.equal(ws.getCell("A2").value, "Stock Closing Sheet - GOLD + LOBBY + LOUNGE");
  assert.equal(ws.getCell("K1").value, "g-staff, lb-staff, ln-staff");
});

test("combined sheet: waits for every section of the shift", () => {
  const sheet = fillVistaSheet({
    key: "gold",
    slugs: ["gold", "lobby", "lounge"],
    date: "2026-12-10",
    sections: [
      { id: "g", name: "Gold", slug: "gold" },
      { id: "lb", name: "Lobby", slug: "lobby" },
      { id: "ln", name: "Lounge", slug: "lounge" },
    ],
    entries: [],
    productNames: new Map(),
  });
  assert.equal(sheet.ready, false);
  assert.deepEqual(sheet.waitingFor, ["Gold", "Lobby", "Lounge"]);
});

test("receipts: staff entries add up by section and shift", async () => {
  const { sumMovements } = await import("../src/lib/vista-period");
  const m = (sectionId: string, shift: "MORNING" | "EVENING", productName: string, receipt: number | null, rejection: number | null) => ({
    sectionId,
    shift,
    productId: `p-${productName}`,
    productName,
    receipt,
    rejection,
  });
  const movements = [
    m("g", "MORNING", "VEG PUFF", 10, 1),
    m("lb", "MORNING", "VEG PUFF", 2.5, null),
    m("lb", "EVENING", "VEG PUFF", 4, 0.5),
    m("k", "MORNING", "VEG PUFF", 100, 100), // Kitchen: not among the sections asked for
    m("ln", "MORNING", "MONSTER", null, 2),
  ];
  const productNames = new Map([["p-VEG PUFF", "VEG PUFF"]]);
  const morning = sumMovements({ movements, sectionIds: ["g", "lb", "ln"], shifts: ["MORNING"], productNames });
  assert.deepEqual(morning.get("veg puff"), { receipt: 12.5, rejection: 1 });
  assert.deepEqual(morning.get("monster"), { receipt: null, rejection: 2 });
  const day = sumMovements({ movements, sectionIds: ["g", "lb", "ln"], shifts: ["MORNING", "EVENING"], productNames });
  assert.deepEqual(day.get("veg puff"), { receipt: 16.5, rejection: 1.5 });
});

test("receipts: staff entries are checked against Vista's Received and Wastage", async () => {
  const { receiptCheck } = await import("../src/lib/vista-period");
  const rows = [
    { name: "VEG PUFF", inReport: true, received: 10, wastage: 0 },
    { name: "EGG PUFF", inReport: true, received: 10, wastage: 0 },
    { name: "MONSTER", inReport: true, received: 0, wastage: 0 },
    { name: "SAMOSA", inReport: false, received: null, wastage: null },
    { name: "ICE CUP", inReport: false, received: null, wastage: null },
  ];
  const staff = new Map([
    ["veg puff", { receipt: 10, rejection: null }], // matches (blank rejection = 0)
    ["egg puff", { receipt: 8, rejection: 1 }], // differs
    ["samosa", { receipt: 4, rejection: null }], // not in Vista report
  ]);
  assert.deepEqual(receiptCheck(rows, staff), [
    { name: "EGG PUFF", staffReceipt: 8, vistaReceived: 10, staffRejection: 1, vistaWastage: 0 },
    { name: "SAMOSA", staffReceipt: 4, vistaReceived: 0, staffRejection: 0, vistaWastage: 0 },
  ]);
});

test("combined figures keep each report's flags, named by location", () => {
  const combined = combineFigures(
    [
      [{ name: "ICE CUP", inReport: true, flags: ["Stocktake adjust 1"], opening: 1, received: 0, sales: 0, wastage: 0, vistaClosing: 1 }],
      [{ name: "ICE CUP", inReport: true, opening: 2, received: 0, sales: 0, wastage: 0, vistaClosing: 2 }],
    ],
    ["Gold", "Lobby"],
  );
  assert.deepEqual(combined[0].flags, ["Gold: Stocktake adjust 1"]);
  assert.equal(combined[0].vistaClosing, 3);
});
