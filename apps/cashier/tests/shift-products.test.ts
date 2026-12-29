import { test } from "node:test";
import assert from "node:assert/strict";
import {
  closingShifts,
  commonOn,
  openingShifts,
  openingSource,
  planClosingShifts,
  planModes,
  planOpeningShifts,
  planPeriodsUsingOpening,
  previousDifferencesFor,
  previousPeriods,
  previousSheetsText,
  productMode,
  readCommonHistory,
  SHEET_PRODUCT_KEYS,
  SHIFT_WISE,
  type StockPlan,
  withCommonChange,
} from "../src/lib/operation-mode";
import { combineCarried, mergeShiftEntries, physicalVarianceOf, sectionOpening, sheetOpening } from "../src/lib/physical-opening";

// Operation 2 with two products: VEG PUFF common to both shifts, EGG PUFF separate per shift.
const VEG = "veg puff";
const EGG = "egg puff";
const mixed: StockPlan = { mode: "day", common: new Set([VEG]) };
const allSeparate: StockPlan = { mode: "day", common: new Set() };
const allCommon: StockPlan = { mode: "day", common: new Set(SHEET_PRODUCT_KEYS) };
const productNames = new Map([
  ["veg", "VEG PUFF"],
  ["egg", "EGG PUFF"],
]);
const modeOfId = (plan: StockPlan) => (id: string) => {
  const name = productNames.get(id);
  return name === undefined ? null : productMode(plan, name.toLowerCase());
};

test("a product moves shift-wise in Operation 1 and when common; separate products move day-wise", () => {
  assert.equal(productMode(SHIFT_WISE, EGG), "shift");
  assert.equal(productMode({ mode: "shift", common: new Set() }, EGG), "shift", "Operation 1 ignores the split");
  assert.equal(productMode(mixed, VEG), "shift");
  assert.equal(productMode(mixed, EGG), "day");
  assert.deepEqual(planModes(SHIFT_WISE), ["shift"]);
  assert.deepEqual(planModes(allSeparate), ["day"], "nothing marked: Operation 2 as before, fully day-wise");
  assert.deepEqual(planModes(allCommon), ["shift"], "everything common: the same as Operation 1");
  assert.deepEqual(planModes(mixed), ["shift", "day"]);
});

test("the shifts a period uses: the union of its products' shifts", () => {
  // Morning and evening sheets use their own shift whatever the split.
  for (const plan of [SHIFT_WISE, allSeparate, allCommon, mixed]) {
    assert.deepEqual(planOpeningShifts(plan, "morning"), ["MORNING"]);
    assert.deepEqual(planOpeningShifts(plan, "evening"), ["EVENING"]);
    assert.deepEqual(planClosingShifts(plan, "morning"), ["MORNING"]);
    assert.deepEqual(planClosingShifts(plan, "evening"), ["EVENING"]);
  }
  // Full day: common products open with the Morning and close with the Evening; separate ones add both.
  assert.deepEqual(planOpeningShifts(allCommon, "day"), ["MORNING"]);
  assert.deepEqual(planClosingShifts(allCommon, "day"), ["EVENING"]);
  assert.deepEqual(planOpeningShifts(mixed, "day"), ["MORNING", "EVENING"]);
  assert.deepEqual(planClosingShifts(mixed, "day"), ["MORNING", "EVENING"]);
  assert.deepEqual(openingShifts(productMode(mixed, VEG), "day"), ["MORNING"]);
  assert.deepEqual(closingShifts(productMode(mixed, VEG), "day"), ["EVENING"]);
  assert.deepEqual(openingShifts(productMode(mixed, EGG), "day"), ["MORNING", "EVENING"]);
  assert.deepEqual(closingShifts(productMode(mixed, EGG), "day"), ["MORNING", "EVENING"]);
});

test("an opening is fixed by every sheet that uses it for some product", () => {
  assert.deepEqual(planPeriodsUsingOpening(SHIFT_WISE, "EVENING"), ["evening"]);
  assert.deepEqual(planPeriodsUsingOpening(allCommon, "EVENING"), ["evening"]);
  assert.deepEqual(planPeriodsUsingOpening(mixed, "EVENING"), ["evening", "day"], "separate products use the Evening opening on the full day");
  assert.deepEqual(planPeriodsUsingOpening(mixed, "MORNING"), ["morning", "day"]);
});

test("where each product's opening carries from, and its previous shift", () => {
  // Evening 25-12: common from today's Morning closing, separate from yesterday's Evening closing.
  assert.deepEqual(openingSource(productMode(mixed, VEG), "2026-12-25", "EVENING"), { date: "2026-12-25", shift: "MORNING" });
  assert.deepEqual(openingSource(productMode(mixed, EGG), "2026-12-25", "EVENING"), { date: "2026-12-24", shift: "EVENING" });
  // Morning 25-12: common from yesterday's Evening closing, separate from yesterday's Morning closing.
  assert.deepEqual(openingSource(productMode(mixed, VEG), "2026-12-25", "MORNING"), { date: "2026-12-24", shift: "EVENING" });
  assert.deepEqual(openingSource(productMode(mixed, EGG), "2026-12-25", "MORNING"), { date: "2026-12-24", shift: "MORNING" });

  assert.deepEqual(previousPeriods(mixed, "2026-12-25", "evening"), [
    { mode: "shift", date: "2026-12-25", period: "morning" },
    { mode: "day", date: "2026-12-24", period: "evening" },
  ]);
  assert.deepEqual(previousPeriods(mixed, "2026-12-25", "day"), [
    { mode: "shift", date: "2026-12-24", period: "evening" },
    { mode: "day", date: "2026-12-24", period: "day" },
  ]);
  assert.deepEqual(previousPeriods(allCommon, "2026-12-25", "evening"), [{ mode: "shift", date: "2026-12-25", period: "morning" }]);
  assert.deepEqual(previousPeriods(allSeparate, "2026-12-25", "evening"), [{ mode: "day", date: "2026-12-24", period: "evening" }]);
});

test("Prev. shift difference: each product from the previous shift of the way it moves", () => {
  const morning = new Map([
    [VEG, -2],
    [EGG, -7],
  ]); // today's Morning sheet
  const yesterdayEvening = new Map([
    [VEG, 4],
    [EGG, 1],
  ]); // yesterday's Evening sheet
  const parts = [
    { mode: "shift" as const, differences: morning },
    { mode: "day" as const, differences: yesterdayEvening },
  ];
  assert.deepEqual([...previousDifferencesFor(mixed, parts)].sort(), [
    [EGG, 1],
    [VEG, -2],
  ]);
  // A product with no difference on its own previous sheet has none, never the other sheet's.
  assert.deepEqual(
    [
      ...previousDifferencesFor(mixed, [
        { mode: "shift", differences: morning },
        { mode: "day", differences: new Map() },
      ]),
    ],
    [[VEG, -2]],
  );
  // One previous shift: all of it (Operation 1, or Operation 2 with one kind only).
  assert.deepEqual([...previousDifferencesFor(SHIFT_WISE, [{ mode: "shift", differences: morning }])], [...morning]);
  assert.deepEqual([...previousDifferencesFor(allSeparate, [{ mode: "day", differences: yesterdayEvening }])], [...yesterdayEvening]);
});

test("the split by date: changes apply from their business date on; nothing marked means all separate", () => {
  assert.equal(commonOn([], "2026-12-25").size, 0);
  let history = withCommonChange([], [VEG, VEG, EGG], "2026-12-20");
  assert.deepEqual(history, [{ common: [EGG, VEG], from: "2026-12-20" }]);
  history = withCommonChange(history, [VEG], "2026-12-25");
  assert.deepEqual([...commonOn(history, "2026-12-19")], []);
  assert.deepEqual([...commonOn(history, "2026-12-24")].sort(), [EGG, VEG]);
  assert.deepEqual([...commonOn(history, "2026-12-25")], [VEG]);
  // Saving again the same day replaces that day's change.
  history = withCommonChange(history, [], "2026-12-25");
  assert.equal(history.length, 2);
  assert.equal(commonOn(history, "2026-12-26").size, 0);
  // Stored values: bad entries and unknown products are dropped.
  assert.deepEqual(
    readCommonHistory({ history: [{ from: "2026-12-01", common: [VEG, "not a product", 3] }, { from: "bad", common: [] }, null, { from: "2026-12-02" }] }),
    [{ from: "2026-12-01", common: [VEG] }],
  );
  assert.deepEqual(readCommonHistory(null), []);
});

test("an opening carried from two closings: each product from its own; a closing not in yet leaves its products blank", () => {
  const morningClosing = {
    mode: "shift" as const,
    figures: new Map([
      ["veg", 10],
      ["egg", 99],
    ]),
    by: "Anu",
    at: new Date(2),
    label: "Morning shift closing, 25-12-2026",
  };
  const yesterdayEvening = {
    mode: "day" as const,
    figures: new Map([
      ["veg", 55],
      ["egg", 3],
    ]),
    by: "Bala",
    at: new Date(1),
    label: "Evening shift closing, 24-12-2026",
  };
  const both = combineCarried([morningClosing, yesterdayEvening], modeOfId(mixed));
  assert.deepEqual([...both.figures!].sort(), [
    ["egg", 3],
    ["veg", 10],
  ]);
  assert.equal(both.by, "Anu, Bala");
  assert.deepEqual(both.at, new Date(2));
  assert.deepEqual(both.pending, []);

  const waiting = combineCarried([{ ...morningClosing, figures: null }, yesterdayEvening], modeOfId(mixed));
  assert.deepEqual([...waiting.figures!], [["egg", 3]], "the common product waits for this morning's closing");
  assert.deepEqual(waiting.pending, ["Morning shift closing, 25-12-2026"]);

  const none = combineCarried(
    [
      { ...morningClosing, figures: null },
      { ...yesterdayEvening, figures: null },
    ],
    modeOfId(mixed),
  );
  assert.equal(none.figures, null);
  assert.equal(sectionOpening(null, none), null, "nothing to carry: no opening");

  // One closing (Operation 1, or one kind only): every figure, as before.
  const one = combineCarried(
    [
      {
        ...morningClosing,
        figures: new Map([
          ["veg", 1],
          ["px", 2],
        ]),
      },
    ],
    modeOfId(mixed),
  );
  assert.deepEqual(
    [...one.figures!],
    [
      ["veg", 1],
      ["px", 2],
    ],
  );
});

test("full day in Operation 2: common products take the Morning opening only, separate ones both", () => {
  const sections = [{ id: "gold", name: "Gold" }];
  const morning = sectionOpening(
    {
      figures: new Map([
        ["veg", 10],
        ["egg", 4],
      ]),
      by: "Store",
      at: new Date(0),
    },
    null,
  );
  const evening = sectionOpening(
    {
      figures: new Map([
        ["veg", 7],
        ["egg", 6],
      ]),
      by: "Store",
      at: new Date(0),
    },
    null,
  );
  const sets = new Map([
    ["gold:MORNING", morning],
    ["gold:EVENING", evening],
  ]);
  const shiftsOf = (key: string) => openingShifts(productMode(mixed, key), "day");
  const day = sheetOpening({ sections, shifts: planOpeningShifts(mixed, "day"), sets, productNames, shiftsOf });
  assert.deepEqual([...day.figures!].sort(), [
    [EGG, 10],
    [VEG, 10],
  ]);
  // A held product blank in the opening of a shift it uses is blank; a shift it does not use is ignored.
  const holds = new Map([["gold", new Set([VEG, EGG])]]);
  const eveningNoVeg = sectionOpening({ figures: new Map([["egg", 6]]), by: "Store", at: new Date(0) }, null);
  const partial = sheetOpening({
    sections,
    shifts: ["MORNING", "EVENING"],
    sets: new Map([
      ["gold:MORNING", morning],
      ["gold:EVENING", eveningNoVeg],
    ]),
    productNames,
    holds,
    shiftsOf,
  });
  assert.deepEqual([...partial.figures!].sort(), [
    [EGG, 10],
    [VEG, 10],
  ]);
  const eveningNoEgg = sectionOpening({ figures: new Map([["veg", 7]]), by: "Store", at: new Date(0) }, null);
  const blankEgg = sheetOpening({
    sections,
    shifts: ["MORNING", "EVENING"],
    sets: new Map([
      ["gold:MORNING", morning],
      ["gold:EVENING", eveningNoEgg],
    ]),
    productNames,
    holds,
    shiftsOf,
  });
  assert.deepEqual([...blankEgg.figures!], [[VEG, 10]], "the separate product is blank, never the Morning figure alone");
});

test("full day in Operation 2: common products take the Evening closing, separate ones both added", () => {
  const e = (shift: string, veg: number | null, egg: number | null) => ({
    sectionId: "gold",
    shift,
    status: "COMPLETED",
    closingStaffName: shift,
    closedAt: null,
    items: [
      { productId: "veg", productName: "VEG PUFF", closing: veg },
      { productId: "egg", productName: "EGG PUFF", closing: egg },
    ],
  });
  const shiftsOf = (item: { productId: string; productName: string }) => closingShifts(productMode(mixed, item.productName.toLowerCase()), "day");
  const [merged] = mergeShiftEntries([e("MORNING", 6, 2), e("EVENING", 4, 5)], planClosingShifts(mixed, "day"), shiftsOf);
  assert.deepEqual(merged.items.map((i) => [i.productId, i.closing]).sort(), [
    ["egg", 7],
    ["veg", 4],
  ]);
  // The Evening did not count the common product: blank, never the Morning's count.
  const [blank] = mergeShiftEntries([e("MORNING", 6, 2), e("EVENING", null, 5)], ["MORNING", "EVENING"], shiftsOf);
  assert.equal(blank.items.find((i) => i.productId === "veg")?.closing, null);
});

test("worked example: Operation 2 with VEG PUFF common and EGG PUFF separate", () => {
  // Morning: opening VEG 10, EGG 4; sold VEG 4, EGG 2; nothing received; counted VEG 6, EGG 2 (balanced).
  assert.equal(physicalVarianceOf({ physical: 6, physicalOpening: 10, received: 0, sales: 4, wastage: 0, vistaIn: true }), 0);
  assert.equal(physicalVarianceOf({ physical: 2, physicalOpening: 4, received: 0, sales: 2, wastage: 0, vistaIn: true }), 0);
  // Evening: VEG opens with the Morning closing (6); EGG with its own stock (yesterday's Evening closing, 6).
  // Received VEG 3; sold VEG 5, EGG 1; counted VEG 4, EGG 5 (balanced).
  const evening = combineCarried(
    [
      {
        mode: "shift",
        figures: new Map([
          ["veg", 6],
          ["egg", 2],
        ]),
        by: null,
        at: null,
        label: "Morning",
      },
      {
        mode: "day",
        figures: new Map([
          ["veg", 9],
          ["egg", 6],
        ]),
        by: null,
        at: null,
        label: "Yesterday's Evening",
      },
    ],
    modeOfId(mixed),
  ).figures!;
  assert.equal(evening.get("veg"), 6);
  assert.equal(evening.get("egg"), 6);
  assert.equal(physicalVarianceOf({ physical: 4, physicalOpening: evening.get("veg")!, received: 3, sales: 5, wastage: 0, vistaIn: true }), 0);
  assert.equal(physicalVarianceOf({ physical: 5, physicalOpening: evening.get("egg")!, received: 0, sales: 1, wastage: 0, vistaIn: true }), 0);
  // Full day: VEG = Evening closing 4 − (Morning opening 10 + 3 − 9 sold) = 0;
  // EGG = (2 + 5) − ((4 + 6) + 0 − 3 sold) = 0. Both balance, as each shift did.
  assert.equal(physicalVarianceOf({ physical: 4, physicalOpening: 10, received: 3, sales: 9, wastage: 0, vistaIn: true }), 0);
  assert.equal(physicalVarianceOf({ physical: 2 + 5, physicalOpening: 4 + 6, received: 0, sales: 3, wastage: 0, vistaIn: true }), 0);
});

test("the previous sheets are named one by one, with the products each is used for", () => {
  assert.equal(previousSheetsText([{ label: "Evening 24-12-2026", products: null }], "Gold"), "the Evening 24-12-2026 Gold sheet");
  assert.equal(previousSheetsText([{ label: "Evening 24-12-2026", products: null }], null), "the Evening 24-12-2026 sheets");
  assert.equal(
    previousSheetsText(
      [
        { label: "Morning 25-12-2026", products: "common" },
        { label: "Evening 24-12-2026", products: "separate" },
      ],
      "Lobby + Lounge",
    ),
    "the Morning 25-12-2026 Lobby + Lounge sheet (common products) and the Evening 24-12-2026 Lobby + Lounge sheet (separate products)",
  );
});
