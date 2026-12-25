import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adjustmentKey,
  applyAdjustments,
  changedByAdmin,
  combineLocations,
  isAdjustField,
  readAdjustments,
  readSnapshot,
  rowField,
  shownStaffFigures,
  summarize,
  toneOf,
  type ClosingRow,
} from "../src/lib/closing-sheet";
import { receiptCheck } from "../src/lib/vista-period";
import type { StockRow } from "../src/lib/vista-sheet";

const row = (name: string, vistaClosing: number | null, physical: number | null, extra: Partial<StockRow> = {}): StockRow => ({
  slNo: 1,
  group: "Bakery Items",
  name,
  inReport: vistaClosing !== null,
  opening: vistaClosing === null ? null : 10,
  received: vistaClosing === null ? null : 2,
  receipt: vistaClosing === null ? null : 1.5,
  transfers: vistaClosing === null ? null : 0.5,
  adjustments: vistaClosing === null ? null : 0,
  sales: vistaClosing === null ? null : 1,
  wastage: vistaClosing === null ? null : 0,
  vistaClosing,
  physical,
  variance: physical !== null && vistaClosing !== null ? physical - vistaClosing : null,
  remark: null,
  notCounted: false,
  flags: [],
  ...extra,
});

test("readAdjustments keeps numbers and blanks, drops the rest", () => {
  assert.deepEqual(readAdjustments({ "veg puff": 4.0004, popcorn: null, bad: "x", neg: -1, inf: Infinity }), {
    "veg puff": 4,
    popcorn: null,
  });
  assert.deepEqual(readAdjustments(null), {});
  assert.deepEqual(readAdjustments([1, 2]), {});
});

test("applyAdjustments replaces physical, keeps the staff count and recomputes variance", () => {
  const rows = [row("VEG PUFF", 10, 8), row("Popcorn", 5.5, 5.5), row("Coke", 3, null)];
  const out = applyAdjustments(rows, { "veg puff": 10, coke: 2.25 }, true);
  assert.deepEqual(
    out.map((r) => [r.physical, r.staff, r.variance, r.adjusted]),
    [
      [10, 8, 0, true],
      [5.5, 5.5, 0, false],
      [2.25, null, -0.75, true],
    ],
  );
});

test("an adjustment to blank marks a stocked product as not counted once ready", () => {
  const [r] = applyAdjustments([row("VEG PUFF", 10, 8)], { "veg puff": null }, true);
  assert.equal(r.physical, null);
  assert.equal(r.variance, null);
  assert.equal(r.notCounted, true);
  const [notReady] = applyAdjustments([row("VEG PUFF", 10, 8)], { "veg puff": null }, false);
  assert.equal(notReady.notCounted, false);
});

test("variance is exact in thousandths", () => {
  const [r] = applyAdjustments([row("Popcorn", 0.3, 0.1)], { popcorn: 0.1 }, true);
  assert.equal(r.variance, -0.2);
});

test("toneOf: red for shortage, white when balanced, green for excess", () => {
  assert.equal(toneOf({ variance: -1 }), "short");
  assert.equal(toneOf({ variance: 0 }), "even");
  assert.equal(toneOf({ variance: 0.001 }), "excess");
  assert.equal(toneOf({ variance: null }), "none");
});

test("summarize counts tones and totals", () => {
  const rows = applyAdjustments(
    [row("A", 10, 8), row("B", 5, 7.5), row("C", 3, 3), row("D", 2, 1.5), row("E", null, 4)],
    { c: 3 },
    true,
  );
  const s = summarize(rows);
  assert.equal(s.short, 2);
  assert.equal(s.excess, 1);
  assert.equal(s.even, 1);
  assert.equal(s.open, 1);
  assert.equal(s.adjusted, 1);
  assert.equal(s.shortQty, 2.5);
  assert.equal(s.excessQty, 2.5);
});

test("combineLocations adds physical; Vista only when every location has its report", () => {
  const gold = applyAdjustments([row("VEG PUFF", 10, 8)], { "veg puff": 9 }, true);
  const lobby = applyAdjustments([row("VEG PUFF", 4, 4)], {}, true);
  const [both] = combineLocations([gold, lobby], { withVista: true, ready: true });
  assert.equal(both.physical, 13);
  assert.equal(both.staff, 12);
  assert.equal(both.vistaClosing, 14);
  assert.equal(both.variance, -1);
  assert.equal(both.adjusted, true);
  assert.equal(both.opening, 20);

  const [noVista] = combineLocations([gold, lobby], { withVista: false, ready: true });
  assert.equal(noVista.physical, 13);
  assert.equal(noVista.vistaClosing, null);
  assert.equal(noVista.variance, null);
  assert.equal(noVista.remark, null);
});

test("combineLocations refuses rows that do not line up", () => {
  const a = applyAdjustments([row("VEG PUFF", 1, 1)], {}, true);
  const b = applyAdjustments([row("Popcorn", 1, 1)], {}, true);
  assert.throws(() => combineLocations([a, b], { withVista: true, ready: true }));
});

test("readSnapshot accepts a stored snapshot and rejects malformed ones", () => {
  const rows: ClosingRow[] = applyAdjustments([row("VEG PUFF", 10, 8)], { "veg puff": 9 }, true);
  const stored = JSON.parse(JSON.stringify({ rows, staffNames: ["Asha"], counted: ["Gold"] }));
  const snap = readSnapshot(stored, 1);
  assert.ok(snap);
  assert.equal(snap.rows[0].physical, 9);
  assert.equal(snap.rows[0].adjusted, true);
  assert.deepEqual(snap.staffNames, ["Asha"]);
  assert.equal(readSnapshot(stored, 2), null);
  assert.equal(readSnapshot({ rows: [{ ...stored.rows[0], physical: "9" }] }, 1), null);
  assert.equal(readSnapshot(null, 1), null);
});

test("staff Receipt & Rejection ride along and add up across locations", () => {
  const gold = applyAdjustments([row("VEG PUFF", 10, 8)], {}, true, new Map([["veg puff", { receipt: 2, rejection: null }]]));
  const lobby = applyAdjustments([row("VEG PUFF", 4, 4)], {}, true, new Map([["veg puff", { receipt: 1.25, rejection: 0.5 }]]));
  assert.equal(gold[0].staffReceipt, 2);
  assert.equal(gold[0].staffRejection, null);
  const [both] = combineLocations([gold, lobby], { withVista: true, ready: true });
  assert.equal(both.staffReceipt, 3.25);
  assert.equal(both.staffRejection, 0.5);
  assert.equal(both.receipt, 3);
  assert.equal(both.transfers, 1);
  assert.equal(both.adjustments, 0);
});

test("readSnapshot reads figures missing from an older snapshot as blank", () => {
  const [r] = applyAdjustments([row("VEG PUFF", 10, 8)], {}, true);
  const older: Record<string, unknown> = { ...r };
  delete older.receipt;
  delete older.staffReceipt;
  const snap = readSnapshot({ rows: [older], staffNames: [], counted: [] }, 1);
  assert.ok(snap);
  assert.equal(snap.rows[0].receipt, null);
  assert.equal(snap.rows[0].staffReceipt, null);
});

test("adjustmentKey keeps Physical closing on the product key and prefixes Receipt / Rejection", () => {
  assert.equal(adjustmentKey("physical", " VEG  Puff "), "veg puff");
  assert.equal(adjustmentKey("receipt", "VEG PUFF"), "receipt:veg puff");
  assert.equal(adjustmentKey("rejection", "VEG PUFF"), "rejection:veg puff");
  assert.ok(isAdjustField("receipt"));
  assert.ok(isAdjustField("sales"));
  assert.deepEqual(readAdjustments({ "receipt:veg puff": 3, "rejection:veg puff": null }), {
    "receipt:veg puff": 3,
    "rejection:veg puff": null,
  });
});

test("the admin's Receipt and Rejection replace the staff's, which stay for reference", () => {
  const staff = new Map([["veg puff", { receipt: 2, rejection: 1 }]]);
  const [r] = applyAdjustments([row("VEG PUFF", 10, 8)], { "receipt:veg puff": 2.5, "rejection:veg puff": null }, true, staff);
  assert.deepEqual(rowField(r, "receipt"), { value: 2.5, original: 2, adjusted: true });
  assert.deepEqual(rowField(r, "rejection"), { value: null, original: 1, adjusted: true });
  assert.deepEqual(rowField(r, "physical"), { value: 8, original: 8, adjusted: false });
  // Physical closing and the variance are not touched.
  assert.equal(r.variance, -2);
  assert.ok(changedByAdmin(r));

  const [plain] = applyAdjustments([row("VEG PUFF", 10, 8)], {}, true, staff);
  assert.deepEqual(rowField(plain, "receipt"), { value: 2, original: 2, adjusted: false });
  assert.ok(!changedByAdmin(plain));
});

test("a Receipt entered by the admin where staff entered none", () => {
  const [r] = applyAdjustments([row("VEG PUFF", 10, 8)], { "receipt:veg puff": 2 }, true);
  assert.deepEqual(rowField(r, "receipt"), { value: 2, original: null, adjusted: true });
  assert.equal(r.staffRejection, null);
  assert.equal(r.rejectionAdjusted, false);
});

test("summarize counts a product once however many of its figures were changed", () => {
  const staff = new Map([["a", { receipt: 1, rejection: 0 }]]);
  const rows = applyAdjustments([row("A", 10, 8), row("B", 5, 5), row("C", 3, 3)], { a: 9, "receipt:a": 2, "rejection:b": 1 }, true, staff);
  assert.equal(summarize(rows).adjusted, 2);
});

test("the Receipt & Rejection check uses the figures as the sheet shows them", () => {
  // Vista: Received 2, Wastage 0 (see row()).
  const staff = new Map([["veg puff", { receipt: 1, rejection: null }]]);
  const before = applyAdjustments([row("VEG PUFF", 10, 8)], {}, true, staff);
  assert.equal(receiptCheck(before, shownStaffFigures(before)).length, 1);
  const after = applyAdjustments([row("VEG PUFF", 10, 8)], { "receipt:veg puff": 2 }, true, staff);
  assert.deepEqual(receiptCheck(after, shownStaffFigures(after)), []);
  const blanked = applyAdjustments([row("VEG PUFF", 10, 8), row("Coke", null, null)], { "receipt:coke": 1 }, true);
  assert.deepEqual(
    receiptCheck(blanked, shownStaffFigures(blanked)).map((d) => [d.name, d.staffReceipt, d.vistaReceived]),
    [
      ["VEG PUFF", 0, 2],
      ["Coke", 1, 0],
    ],
  );
});

test("combineLocations adds the shown and the entered Receipt / Rejection", () => {
  const gold = applyAdjustments([row("VEG PUFF", 10, 8)], { "receipt:veg puff": 3 }, true, new Map([["veg puff", { receipt: 2, rejection: null }]]));
  const lobby = applyAdjustments([row("VEG PUFF", 4, 4)], {}, true, new Map([["veg puff", { receipt: 1, rejection: 0.5 }]]));
  const [both] = combineLocations([gold, lobby], { withVista: true, ready: true });
  assert.equal(both.staffReceipt, 4);
  assert.equal(both.enteredReceipt, 3);
  assert.equal(both.receiptAdjusted, true);
  assert.equal(both.staffRejection, 0.5);
  assert.equal(both.enteredRejection, 0.5);
  assert.equal(both.rejectionAdjusted, false);
  assert.equal(both.adjusted, false);
});

test("readSnapshot keeps changed Receipt / Rejection; older snapshots read them as entered", () => {
  const staff = new Map([["veg puff", { receipt: 2, rejection: 1 }]]);
  const rows = applyAdjustments([row("VEG PUFF", 10, 8)], { "receipt:veg puff": 5 }, true, staff);
  const snap = readSnapshot(JSON.parse(JSON.stringify({ rows, staffNames: [], counted: [] })), 1);
  assert.ok(snap);
  assert.deepEqual(rowField(snap.rows[0], "receipt"), { value: 5, original: 2, adjusted: true });
  assert.deepEqual(rowField(snap.rows[0], "rejection"), { value: 1, original: 1, adjusted: false });

  const older: Record<string, unknown> = { ...applyAdjustments([row("VEG PUFF", 10, 8)], {}, true, staff)[0] };
  for (const k of ["enteredReceipt", "enteredRejection", "receiptAdjusted", "rejectionAdjusted"]) delete older[k];
  const old = readSnapshot({ rows: [older], staffNames: [], counted: [] }, 1);
  assert.ok(old);
  assert.deepEqual(rowField(old.rows[0], "receipt"), { value: 2, original: 2, adjusted: false });
  assert.deepEqual(rowField(old.rows[0], "rejection"), { value: 1, original: 1, adjusted: false });
});

test("readSnapshot with the product list puts rows in its order and keeps other products after them", () => {
  const rows: ClosingRow[] = applyAdjustments([row("VEG PUFF", 10, 8), row("Popcorn", 5, 5)], {}, true);
  const stored = JSON.parse(JSON.stringify({ rows, staffNames: [], counted: [] }));
  const snap = readSnapshot(stored, ["Popcorn", "VEG PUFF"]);
  assert.ok(snap);
  assert.deepEqual(
    snap.rows.map((r) => r.name),
    ["Popcorn", "VEG PUFF"],
  );
  // A product it does not hold reads as blank; one no longer on the list follows the list's products.
  const other = readSnapshot(stored, ["Popcorn", "Nachos"])!;
  assert.deepEqual(other.rows.map((r) => r.name), ["Popcorn", "Nachos", "VEG PUFF"]);
  assert.equal(other.rows[1].physical, null);
  assert.equal(other.rows[2].physical, 8);
  assert.equal(readSnapshot({ ...stored, rows: [stored.rows[0], stored.rows[0]] }, ["Popcorn", "VEG PUFF"]), null);
});
