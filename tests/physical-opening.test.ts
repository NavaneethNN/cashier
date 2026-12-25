import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { canAllocate, homePath } from "../src/lib/auth/token";
import {
  adjustmentKey,
  applyAdjustments,
  combineLocations,
  computeRow,
  physicalToneOf,
  readSnapshot,
  rowSource,
} from "../src/lib/closing-sheet";
import { closingShifts, openingShifts, openingSource, periodsUsingOpening, previousPeriod } from "../src/lib/operation-mode";
import {
  carriedFrom,
  mergeShiftEntries,
  physicalVarianceOf,
  readOpeningFigures,
  sectionOpening,
  sheetOpening,
} from "../src/lib/physical-opening";
import { canManageRole, declaresCash, editsClosing, isAdminRole, isStaffRole, isStoreRole, ROLE_LABEL, usesPin } from "../src/lib/roles";
import { buildStockSheet, FIRST_ROW, physicalVarianceFormula } from "../src/lib/stock-sheet";
import { previousShift } from "../src/lib/vista-period";
import { VISTA_PRODUCTS } from "../src/lib/vista-products";
import type { StockRow } from "../src/lib/vista-sheet";

/**
 * Physical opening (entered by the store, or carried forward from a closing count),
 * Physical variance = Physical closing − (Physical opening + Received − Sales − Wastage),
 * the two operation modes, and the store role.
 */

const vistaRow = (extra: Partial<StockRow> = {}): StockRow => ({
  slNo: 1,
  group: "Bakery Items",
  name: "VEG PUFF",
  inReport: true,
  opening: 10,
  received: 6,
  receipt: 0,
  transfers: 6,
  adjustments: 0,
  sales: 4,
  wastage: 1,
  vistaClosing: 11,
  physical: 9,
  variance: -2,
  remark: null,
  notCounted: false,
  flags: [],
  ...extra,
});

test("operation 1 (shift-wise): Morning closing is the Evening opening; Evening's previous shift is this Morning", () => {
  assert.deepEqual(openingSource("shift", "2026-12-25", "EVENING"), { date: "2026-12-25", shift: "MORNING" });
  assert.deepEqual(openingSource("shift", "2026-12-25", "MORNING"), { date: "2026-12-24", shift: "EVENING" });
  assert.deepEqual(previousPeriod("shift", "2026-12-25", "evening"), { date: "2026-12-25", period: "morning" });
  assert.deepEqual(previousPeriod("shift", "2026-12-25", "morning"), { date: "2026-12-24", period: "evening" });
  assert.deepEqual(previousPeriod("shift", "2026-12-25", "day"), { date: "2026-12-24", period: "evening" });
  // The default stays as it was before the setting existed.
  assert.deepEqual(previousShift("2026-12-25", "evening"), { date: "2026-12-25", period: "morning" });
  assert.deepEqual(openingShifts("shift", "day"), ["MORNING"]);
  assert.deepEqual(closingShifts("shift", "day"), ["EVENING"], "the full day still compares the Evening closing");
});

test("operation 2 (day-wise): each shift carries on from the same shift the day before", () => {
  assert.deepEqual(openingSource("day", "2026-12-25", "MORNING"), { date: "2026-12-24", shift: "MORNING" });
  assert.deepEqual(openingSource("day", "2026-12-25", "EVENING"), { date: "2026-12-24", shift: "EVENING" }, "never the same day's Morning");
  assert.deepEqual(previousShift("2026-12-25", "morning", "day"), { date: "2026-12-24", period: "morning" });
  assert.deepEqual(previousShift("2026-12-25", "evening", "day"), { date: "2026-12-24", period: "evening" });
  assert.deepEqual(previousShift("2026-01-01", "day", "day"), { date: "2025-12-31", period: "day" });
  assert.deepEqual(openingShifts("day", "day"), ["MORNING", "EVENING"], "two stocks: both openings");
  assert.deepEqual(closingShifts("day", "day"), ["MORNING", "EVENING"], "and both closings");
  assert.deepEqual(openingShifts("day", "evening"), ["EVENING"]);
});

test("an opening is fixed once any sheet that uses it is locked", () => {
  assert.deepEqual(periodsUsingOpening("shift", "MORNING"), ["morning", "day"]);
  assert.deepEqual(periodsUsingOpening("shift", "EVENING"), ["evening"]);
  assert.deepEqual(periodsUsingOpening("day", "EVENING"), ["evening", "day"]);
});

test("physical variance: Physical closing − (Physical opening + Received − Sales − Wastage), exact", () => {
  // 9 − (10 + 6 − 4 − 1) = −2
  assert.equal(physicalVarianceOf({ physical: 9, physicalOpening: 10, received: 6, sales: 4, wastage: 1, vistaIn: true }), -2);
  assert.equal(physicalVarianceOf({ physical: 0.3, physicalOpening: 0.1, received: 0.2, sales: null, wastage: null, vistaIn: true }), 0, "0.3 − (0.1 + 0.2) is exactly 0");
  assert.equal(physicalVarianceOf({ physical: 12, physicalOpening: 10, received: null, sales: null, wastage: null, vistaIn: true }), 2, "blank movements count as 0");
});

test("physical variance is blank, never a fake shortage, without an opening, a closing or the Vista report", () => {
  const base = { physical: 9, physicalOpening: 10, received: 6, sales: 4, wastage: 1, vistaIn: true };
  assert.equal(physicalVarianceOf({ ...base, physicalOpening: null }), null);
  assert.equal(physicalVarianceOf({ ...base, physical: null }), null);
  assert.equal(physicalVarianceOf({ ...base, vistaIn: false }), null);
});

test("the closing row carries the physical opening and variance, and follows the admin's edits", () => {
  const s = rowSource(vistaRow(), true, { receipt: 6, rejection: 1 }, { physicalOpening: 12, vistaIn: true });
  const row = computeRow(s, {});
  assert.equal(row.physicalOpening, 12);
  assert.equal(row.physicalVariance, -4, "9 − (12 + 6 − 4 − 1)");
  assert.equal(row.variance, -2, "the Vista variance is unchanged");
  assert.equal(physicalToneOf(row), "short");
  // The admin changes Sales to 6 and Physical to 7: 7 − (12 + 6 − 6 − 1) = −4.
  const edited = computeRow(s, { [adjustmentKey("sales", "VEG PUFF")]: 6, [adjustmentKey("physical", "VEG PUFF")]: 7 });
  assert.equal(edited.physicalVariance, -4);
  const balanced = computeRow(rowSource(vistaRow({ physical: 13 }), true, undefined, { physicalOpening: 12, vistaIn: true }), {});
  assert.equal(balanced.physicalVariance, 0);
  assert.equal(physicalToneOf(balanced), "even");
  assert.equal(computeRow(rowSource(vistaRow(), true), {}).physicalVariance, null, "no opening: blank");
});

test("applyAdjustments takes each product's opening from the sheet's openings, by name", () => {
  const rows = applyAdjustments([vistaRow(), vistaRow({ slNo: 2, name: "EGG PUFF", physical: 3 })], {}, true, new Map(), {
    figures: new Map([["veg puff", 11]]),
    vistaIn: true,
  });
  assert.equal(rows[0].physicalOpening, 11);
  assert.equal(rows[0].physicalVariance, -3);
  assert.equal(rows[1].physicalOpening, null);
  assert.equal(rows[1].physicalVariance, null);
  const none = applyAdjustments([vistaRow()], {}, true, new Map(), { figures: null, vistaIn: true });
  assert.equal(none[0].physicalVariance, null);
});

test("the overall sheet adds the locations' physical openings and variances; blank when a location has no opening", () => {
  const at = (opening: number | null, physical: number | null) =>
    applyAdjustments([vistaRow({ physical })], {}, true, new Map(), { figures: opening === null ? null : new Map([["veg puff", opening]]), vistaIn: true });
  const both = combineLocations([at(10, 9), at(10, 11)], { withVista: true, ready: true });
  assert.equal(both[0].physicalOpening, 20);
  assert.equal(both[0].physicalVariance, -2 + 0, "−2 and 0");
  const missing = combineLocations([at(10, 9), at(null, 11)], { withVista: true, ready: true });
  assert.equal(missing[0].physicalVariance, null, "a location with a closing but no opening blanks the overall");
  const notHeld = combineLocations([at(10, 9), at(null, null)], { withVista: true, ready: true });
  assert.equal(notHeld[0].physicalVariance, null, "Vista moved stock at a location nobody counted: blank");
  const empty = applyAdjustments([vistaRow({ physical: null, received: 0, sales: 0, wastage: 0, transfers: 0 })], {}, true, new Map(), { figures: null, vistaIn: true });
  const quiet = combineLocations([at(10, 9), empty], { withVista: true, ready: true });
  assert.equal(quiet[0].physicalVariance, -2, "a location holding none of the product changes nothing");
});

test("a sheet's opening adds its sections (Lobby + Lounge); any section without one blanks the sheet", () => {
  const productNames = new Map([
    ["p1", "VEG PUFF"],
    ["p2", "egg puff"],
  ]);
  const sections = [
    { id: "lobby", name: "Lobby" },
    { id: "lounge", name: "Lounge" },
  ];
  const entered = sectionOpening({ figures: new Map([["p1", 5], ["p2", 1.5]]), by: "Store", at: new Date(0) }, null);
  const carried = sectionOpening(null, { figures: new Map([["p1", 2], ["px", 9]]), by: "Raj", at: null });
  const sets = new Map([
    ["lobby:MORNING", entered],
    ["lounge:MORNING", carried],
  ]);
  const sheet = sheetOpening({ sections, shifts: ["MORNING"], sets, productNames });
  assert.deepEqual([...sheet.figures!], [
    ["veg puff", 7],
    ["egg puff", 1.5],
  ]);
  assert.deepEqual(sheet.parts.map((p) => [p.section, p.kind]), [
    ["Lobby", "entered"],
    ["Lounge", "carried"],
  ]);
  const half = sheetOpening({ sections, shifts: ["MORNING"], sets: new Map([["lobby:MORNING", entered]]), productNames });
  assert.equal(half.figures, null);
  assert.deepEqual(half.missing, ["Lounge"]);
  const twoShifts = sheetOpening({ sections: [sections[0]], shifts: ["MORNING", "EVENING"], sets, productNames });
  assert.deepEqual(twoShifts.missing, ["Lobby Evening shift"]);
});

test("what the store saved wins over the carried-forward closing; a closing carries only once submitted", () => {
  const saved = { figures: new Map([["p1", 1]]), by: "Store", at: new Date(0) };
  assert.equal(sectionOpening(saved, { figures: new Map([["p1", 4]]), by: null, at: null })?.kind, "entered");
  assert.equal(sectionOpening(null, { figures: null, by: null, at: null }), null);
  const items = [
    { productId: "p1", productName: "VEG PUFF", closing: 3 },
    { productId: "p2", productName: "EGG PUFF", closing: null },
  ];
  assert.deepEqual([...carriedFrom({ status: "COMPLETED", items, closingStaffName: "Raj" })!], [["p1", 3]]);
  assert.equal(carriedFrom({ status: "PENDING", items, closingStaffName: null }), null);
  assert.deepEqual([...readOpeningFigures({ p1: 2.0004, p2: -1, p3: "x", p4: 0 })], [
    ["p1", 2],
    ["p4", 0],
  ]);
});

test("day-wise full day: each section's Morning and Evening closings are added", () => {
  const e = (shift: string, status: string, closing: number | null, closedAt: Date | null = null) => ({
    sectionId: "gold",
    shift,
    status,
    closingStaffName: shift === "MORNING" ? "Anu" : "Bala",
    closedAt,
    items: [{ productId: "p1", productName: "VEG PUFF", closing }],
  });
  const both = ["MORNING", "EVENING"];
  const [merged] = mergeShiftEntries([e("MORNING", "COMPLETED", 4), e("EVENING", "COMPLETED", 6)], both);
  assert.equal(merged.status, "COMPLETED");
  assert.equal(merged.items[0].closing, 10);
  assert.equal(merged.closingStaffName, "Anu, Bala");
  assert.equal(merged.closedAt, null);
  const [waiting] = mergeShiftEntries([e("MORNING", "COMPLETED", 4), e("EVENING", "PENDING", null)], both);
  assert.equal(waiting.status, "PENDING", "waits for the Evening count");
  assert.equal(waiting.items[0].closing, 4);
  // Review fix: an Evening count not started yet keeps the full day waiting (it used to count as submitted).
  const [notStarted] = mergeShiftEntries([e("MORNING", "COMPLETED", 4, new Date(0))], both);
  assert.equal(notStarted.status, "PENDING");
  assert.equal(notStarted.closedAt, null);
});

test("locked sheets: old snapshots read the physical columns as blank, new ones keep them", () => {
  const row = { ...computeRow(rowSource(vistaRow(), true, undefined, { physicalOpening: 12, vistaIn: true }), {}), source: null };
  const kept = readSnapshot({ rows: [row] }, VISTA_PRODUCTS)!;
  const veg = kept.rows.find((r) => r.name === "VEG PUFF")!;
  assert.equal(veg.physicalOpening, 12);
  assert.equal(veg.physicalVariance, -4);
  const { physicalOpening, physicalVariance, ...old } = row;
  assert.equal(typeof physicalOpening, "number");
  assert.equal(typeof physicalVariance, "number");
  const older = readSnapshot({ rows: [old] }, VISTA_PRODUCTS)!.rows.find((r) => r.name === "VEG PUFF")!;
  assert.equal(older.physicalOpening, null);
  assert.equal(older.physicalVariance, null);
});

test("the download has Physical Opening (N) and Physical Variance (O) after Variance; blank stays blank", async () => {
  const rows = [
    { name: "VEG PUFF", group: "Bakery Items", opening: 10, received: 6, sales: 4, wastage: 1, vistaClosing: 11, physical: 9, physicalOpening: 12, physicalVariance: -4 },
    { name: "EGG PUFF", group: "Bakery Items", opening: 5, received: 0, sales: 1, wastage: 0, vistaClosing: 4, physical: 4, physicalOpening: null, physicalVariance: null },
  ];
  const buffer = await buildStockSheet({ sheetName: "Gold", location: "GOLD", date: "2026-12-25", staffNames: [], rows });
  const xml = await (await JSZip.loadAsync(buffer)).file("xl/worksheets/sheet1.xml")!.async("string");
  const cell = (ref: string) => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>([\\s\\S]*?)</c>)`).exec(xml)?.[1] ?? "";
  const v = (ref: string) => /<v>([^<]*)<\/v>/.exec(cell(ref))?.[1];
  assert.match(cell("N3"), /Physical Opening/);
  assert.match(cell("O3"), /Physical Variance/);
  assert.match(cell("P3"), /Return to Store/);
  assert.match(cell("Q3"), /Remarks/);
  const r = FIRST_ROW;
  assert.equal(v(`N${r}`), "12");
  assert.equal(v(`O${r}`), "-4");
  assert.equal(/<f>([\s\S]*?)<\/f>/.exec(cell(`O${r}`))?.[1], physicalVarianceFormula(r));
  assert.equal(v(`N${r + 1}`), undefined);
  assert.equal(cell(`O${r + 1}`), "", "no opening: no formula, no figure");
  assert.match(xml, /<mergeCell ref="K1:Q1"\/>/, "the staff names span to the last column");
  assert.match(xml, /<mergeCell ref="A2:Q2"\/>/, "the title spans every column");
});

test("the store role: its own pages, edits the Stock Closing, never counts or declares cash", () => {
  assert.equal(homePath({ role: "STORE" }), "/store");
  assert.equal(isStoreRole("STORE"), true);
  assert.equal(isAdminRole("STORE"), false, "not the admin pages");
  assert.equal(isStaffRole("STORE"), false, "no counting, roster or staff pages");
  assert.equal(declaresCash("STORE"), false, "no cash");
  assert.equal(canAllocate("STORE"), false, "no duty allocation");
  assert.equal(editsClosing("STORE"), true);
  assert.equal(editsClosing("ADMIN"), true);
  assert.equal(editsClosing("DUTY_OFFICER"), true);
  assert.equal(editsClosing("TL"), false);
  assert.equal(usesPin("STORE"), true);
  assert.equal(canManageRole("ADMIN", "STORE"), true);
  assert.equal(canManageRole("DUTY_OFFICER", "STORE"), true);
  assert.equal(canManageRole("TL", "STORE"), false);
  assert.equal(ROLE_LABEL.STORE, "Store");
});
