import { test } from "node:test";
import assert from "node:assert/strict";
import { adjustmentKey, applyAdjustments, summarize } from "../src/lib/closing-sheet";
import { columnInUse, hiddenColumns, OPTIONAL_COLUMNS, readClosingColumns } from "../src/lib/closing-columns";
import { colOf, COLUMNS, columnLayout, FIRST_COL, FULL_LAYOUT } from "../src/app/admin/closing/sheet/columns";
import type { StockRow } from "../src/lib/vista-sheet";

const row = (name: string, extra: Partial<StockRow> = {}): StockRow => ({
  slNo: 1,
  group: "Bakery Items",
  name,
  inReport: true,
  opening: 10,
  received: 2,
  receipt: 0,
  transfers: 2,
  adjustments: 0,
  sales: 1,
  wastage: 1,
  vistaClosing: 10,
  physical: 9,
  variance: -1,
  remark: null,
  notCounted: false,
  flags: [],
  ...extra,
});

test("the setting reads as every optional column hidden when it was never saved or is unreadable", () => {
  for (const v of [undefined, null, {}, { shown: "staffReceipt" }, 3]) assert.deepEqual(readClosingColumns(v).shown, []);
  const s = readClosingColumns({ shown: ["returnToStore", "nonsense", "complimentary"], since: "2026-12-30T18:00:00.000Z", byName: "NAVANEETH NN" });
  assert.deepEqual(s.shown, ["complimentary", "returnToStore"]);
  assert.equal(s.byName, "NAVANEETH NN");
});

test("an unused sheet hides the five optional columns; a column turned on in Settings shows", () => {
  const rows = applyAdjustments([row("VEG PUFF"), row("COKE", { adjustments: null, wastage: 0 })], {}, true);
  assert.deepEqual([...hiddenColumns([], rows)], [...OPTIONAL_COLUMNS]);
  assert.deepEqual([...hiddenColumns(["complimentary"], rows)], ["adjustments", "staffReceipt", "staffRejection", "returnToStore"]);
});

test("a hidden column still shows on a sheet with a figure in it: Vista adjustment, staff entry or the admin's", () => {
  const vista = applyAdjustments([row("VEG PUFF", { adjustments: -1 })], {}, true);
  assert.equal(columnInUse(vista, "adjustments"), true);
  const staff = applyAdjustments([row("VEG PUFF")], {}, true, new Map([["veg puff", { receipt: 3, rejection: null }]]));
  assert.equal(columnInUse(staff, "staffReceipt"), true);
  assert.equal(columnInUse(staff, "staffRejection"), false);
  const admin = applyAdjustments([row("VEG PUFF")], { [adjustmentKey("returnToStore", "VEG PUFF")]: 2 }, true);
  assert.deepEqual([...hiddenColumns([], admin)], ["adjustments", "staffReceipt", "complimentary", "staffRejection"]);
});

test("a change the admin saved in a hidden column shows it, even when it was set back to 0 or blank (15 Dec)", () => {
  const rows = applyAdjustments(
    [row("COCONATA DRINK")],
    { [adjustmentKey("complimentary", "COCONATA DRINK")]: 0, [adjustmentKey("rejection", "COCONATA DRINK")]: null },
    true,
  );
  assert.equal(columnInUse(rows, "complimentary"), true);
  assert.equal(columnInUse(rows, "staffRejection"), true);
  assert.equal(columnInUse(rows, "returnToStore"), false);
});

test("hiding columns changes no figure: totals, variances and the summary are the same", () => {
  const rows = applyAdjustments([row("VEG PUFF", { adjustments: 0 }), row("COKE", { physical: 12, vistaClosing: 10 })], {}, true);
  const before = JSON.stringify({ rows, summary: summarize(rows) });
  hiddenColumns([], rows);
  columnLayout(new Set(OPTIONAL_COLUMNS));
  assert.equal(JSON.stringify({ rows, summary: summarize(rows) }), before);
  assert.deepEqual(
    rows.map((r) => [r.total, r.variance]),
    [
      [12, -1],
      [12, 2],
    ],
  );
});

test("the grid's column indices follow the shown columns, and keyboard bounds and editing stay on them", () => {
  assert.equal(FULL_LAYOUT.columns.length, COLUMNS.length);
  assert.equal(FULL_LAYOUT.lastCol, COLUMNS.length + 1);
  const layout = columnLayout(new Set(OPTIONAL_COLUMNS));
  assert.equal(layout.columns.length, COLUMNS.length - 5);
  assert.equal(layout.lastCol, COLUMNS.length - 4);
  assert.deepEqual(
    layout.columns.map((c) => c.key),
    [
      "opening",
      "transfers",
      "wastage",
      "total",
      "sales",
      "vistaClosing",
      "physical",
      "prevShortage",
      "variance",
      "physicalOpening",
      "physicalVariance",
      "remarks",
    ],
  );
  assert.equal(layout.col.wastage, 4);
  assert.equal(layout.col.staffReceipt, undefined);
  assert.equal(layout.shows("staffReceipt"), false);
  assert.equal(layout.shows("physical"), true);
  assert.equal(layout.editFields[layout.physicalCol], "physical");
  assert.equal(layout.editFields[layout.col.wastage!], "wastage");
  assert.equal(layout.editFields[layout.col.total!], undefined);
  assert.equal(Object.values(layout.editFields).includes("receipt"), false);
  // Every index from Item description to the last column is a column of the layout.
  for (let c = FIRST_COL; c <= layout.lastCol; c++) assert.notEqual(layout.keyAt(c), null);
  assert.equal(layout.keyAt(layout.lastCol + 1), null);
});

test("the selected cell keeps its column when columns show or hide", () => {
  const all = FULL_LAYOUT;
  const some = columnLayout(new Set(OPTIONAL_COLUMNS));
  const key = all.keyAt(all.col.physical!)!;
  assert.equal(some.keyAt(colOf(some, key)), "physical");
  // A selected column that gets hidden falls back to the product's name.
  assert.equal(colOf(some, "returnToStore"), FIRST_COL);
  assert.equal(colOf(some, "item"), FIRST_COL);
  assert.equal(colOf(some, "sl"), 0);
});
