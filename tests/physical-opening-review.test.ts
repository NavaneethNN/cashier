import { test } from "node:test";
import assert from "node:assert/strict";
import { applyAdjustments, combineLocations } from "../src/lib/closing-sheet";
import { modeOn, readModeHistory, withModeChange } from "../src/lib/operation-mode";
import { openingText, physicalVarianceOf, sectionOpening, sheetOpening } from "../src/lib/physical-opening";
import { parseQuantity } from "../src/lib/quantity";
import { canManageRole, pinSetByAdmin } from "../src/lib/roles";
import { physicalVarianceFormula } from "../src/lib/stock-sheet";
import type { StockRow } from "../src/lib/vista-sheet";

/** Fixes from the review of the physical opening work, one test each. */

const row = (extra: Partial<StockRow> = {}): StockRow => ({
  slNo: 1,
  group: "Bakery Items",
  name: "VEG PUFF",
  inReport: true,
  opening: 10,
  received: 0,
  receipt: 0,
  transfers: 0,
  adjustments: 0,
  sales: 1,
  wastage: 0,
  vistaClosing: 9,
  physical: 4,
  variance: null,
  remark: null,
  notCounted: false,
  flags: [],
  ...extra,
});
const at = (r: Partial<StockRow>, opening: number | null, vistaIn = true) =>
  applyAdjustments([row(r)], {}, true, new Map(), { figures: opening === null ? null : new Map([["veg puff", opening]]), vistaIn });

test("a figure of 1000 or more fills the opening form as plain digits and saves (no 1,200)", () => {
  assert.equal(openingText(1200), "1200");
  assert.equal(openingText(1234.5), "1234.5");
  assert.equal(openingText(undefined), "");
  assert.deepEqual(parseQuantity(openingText(1200)), { ok: true, value: 1200 });
});

test("the store person's PIN is set by the admin, never claimed by whoever types the Staff ID first", () => {
  assert.equal(pinSetByAdmin("STORE"), true);
  assert.equal(pinSetByAdmin("DUTY_OFFICER"), true);
  assert.equal(pinSetByAdmin("TL"), false);
  assert.equal(pinSetByAdmin("ASSOCIATE"), false);
  assert.equal(canManageRole("DUTY_OFFICER", "STORE"), true, "a duty officer may set the store PIN");
});

test("Overall physical variance follows the overall row's own sums, as the download's formula does", () => {
  // Gold: opening 5, sales 1, physical 4 (balanced). Kitchen: opening 3 carried, not counted.
  const gold = at({ opening: 5, sales: 1, vistaClosing: 4, physical: 4 }, 5);
  const kitchen = at({ opening: 3, sales: 0, vistaClosing: 3, physical: null }, 3);
  const [o] = combineLocations([gold, kitchen], { withVista: true, ready: true });
  assert.equal(gold[0].physicalVariance, 0);
  assert.equal(o.physicalOpening, 8);
  assert.equal(o.physicalVariance, null, "an opening without a closing is not a balance (it was 0, Excel said −3)");
  // Both counted: overall = (4 + 2) − (5 + 3 − 1 − 1) = 0, the same as its columns give.
  const k2 = at({ opening: 3, sales: 1, vistaClosing: 2, physical: 2 }, 3);
  const [o2] = combineLocations([gold, k2], { withVista: true, ready: true });
  assert.equal(o2.physicalVariance, physicalVarianceOf({ physical: o2.physical, physicalOpening: o2.physicalOpening, received: o2.received, sales: o2.sales, wastage: o2.wastage, vistaIn: true }));
  assert.equal(o2.physicalVariance, 0);
});

test("Overall physical variance is blank while a location's Vista report is missing or a count is still in", () => {
  const gold = at({ opening: 5, sales: 2, vistaClosing: 3, physical: 3 }, 5);
  const kitchen = at({ inReport: false, opening: null, sales: null, vistaClosing: null, physical: null }, null, false);
  assert.equal(combineLocations([gold, kitchen], { withVista: false, ready: true })[0].physicalVariance, null, "it was 0 with blank Sales; Excel said −2");
  assert.equal(combineLocations([gold, gold], { withVista: true, ready: false })[0].physicalVariance, null, "a location still counting");
});

test("a sheet that cannot be compared yet (Kitchen without the Lobby report, a section still counting) shows no physical variance", () => {
  assert.equal(at({ physical: 4 }, 5, false)[0].physicalVariance, null);
  assert.equal(at({ physical: 4 }, 5, true)[0].physicalVariance, 4 - (5 - 1));
});

test("Lobby + Lounge: a section that holds a product but left it blank makes that product's opening blank, not the other's figure", () => {
  const productNames = new Map([
    ["x", "VEG PUFF"],
    ["y", "EGG PUFF"],
  ]);
  const sections = [
    { id: "lobby", name: "Lobby" },
    { id: "lounge", name: "Lounge" },
  ];
  const sets = new Map([
    ["lobby:MORNING", sectionOpening({ figures: new Map([["x", 5], ["y", 2]]), by: null, at: null }, null)],
    ["lounge:MORNING", sectionOpening({ figures: new Map([["y", 1]]), by: null, at: null }, null)],
  ]);
  const holds = new Map([
    ["lobby", new Set(["veg puff", "egg puff"])],
    ["lounge", new Set(["veg puff", "egg puff"])],
  ]);
  const sheet = sheetOpening({ sections, shifts: ["MORNING"], sets, productNames, holds });
  assert.equal(sheet.figures!.get("veg puff"), undefined, "Lounge holds VEG PUFF but did not count it: blank (it was 5, a false excess)");
  assert.equal(sheet.figures!.get("egg puff"), 3);
  // A product the Lounge does not hold stays the Lobby's figure.
  const lobbyOnly = sheetOpening({ sections, shifts: ["MORNING"], sets, productNames, holds: new Map([["lobby", new Set(["veg puff", "egg puff"])], ["lounge", new Set(["egg puff"])]]) });
  assert.equal(lobbyOnly.figures!.get("veg puff"), 5);
});

test("a mode switch applies from its date on: earlier days keep the mode they had", () => {
  assert.equal(modeOn([], "2026-12-25"), "shift");
  const history = withModeChange([], "day", "2026-12-25");
  assert.equal(modeOn(history, "2026-12-24"), "shift", "yesterday is not rewritten");
  assert.equal(modeOn(history, "2026-12-25"), "day");
  assert.equal(modeOn(history, "2027-01-02"), "day");
  const back = withModeChange(history, "shift", "2026-12-30");
  assert.equal(modeOn(back, "2026-12-28"), "day");
  assert.equal(modeOn(back, "2026-12-30"), "shift");
  // Switching twice on one day keeps only the last choice for that day.
  assert.deepEqual(withModeChange(back, "day", "2026-12-30"), [
    { mode: "day", from: "2026-12-25" },
    { mode: "day", from: "2026-12-30" },
  ]);
  // A value saved before the history existed applies to every date; junk is dropped.
  assert.equal(modeOn(readModeHistory({ mode: "day" }), "2020-01-01"), "day");
  assert.deepEqual(readModeHistory({ history: [{ mode: "x", from: "2026-01-01" }, { mode: "day", from: "bad" }] }), []);
});

test("the download's Physical variance reads typed sums in K and N, like the sheet's own Variance", () => {
  const f = physicalVarianceFormula(7);
  assert.match(f, /^IF\(OR\(K7="",N7=""\),"",SUMPRODUCT\(--\(0&amp;TRIM\(MID\(SUBSTITUTE\(K7,/);
  assert.match(f, /-\(SUMPRODUCT\(--\(0&amp;TRIM\(MID\(SUBSTITUTE\(N7,/);
  assert.match(f, /\+IF\(E7="",0,E7\)-IF\(I7="",0,I7\)-IF\(G7="",0,G7\)\)\)$/);
});
