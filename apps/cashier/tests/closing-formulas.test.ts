import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import {
  adjustmentKey,
  applyAdjustments,
  carryShortage,
  combineLocations,
  computeRow,
  readAdjustments,
  readFigure,
  readSnapshot,
  rowField,
  rowSource,
  sheetRows,
  differencesOf,
  summarize,
  toneOf,
  varianceSummary,
  type Adjustments,
} from "../src/lib/closing-sheet";
import { buildStockSheet, FIRST_ROW } from "../src/lib/stock-sheet";
import { KITCHEN_ONLY_PRODUCTS, SHEET_GROUPS, VISTA_GROUPS, VISTA_PRODUCTS } from "../src/lib/vista-products";
import type { StockRow } from "../src/lib/vista-sheet";
import { previousShift } from "../src/lib/vista-period";

/**
 * The admin Stock Closing table as a spreadsheet: every figure can be typed (sums too),
 * and Received, Total, Vista closing, Variance and the colours follow at once, exact in
 * thousandths, from the same formulas on the server and in the browser.
 */

// A Vista row as uploaded today: Receipt (B) 0, Transfers 6, Adjustments 0, so Received = 6.
// Vista's own identity holds: 10 + 6 − 4 − 1 = 11.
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
const src = (extra: Partial<StockRow> = {}, staff = { receipt: 6, rejection: 1 }) => rowSource(vistaRow(extra), true, staff);
const key = adjustmentKey;

test("typed figures: sums work out like a spreadsheet (1+1 is 2), exactly", () => {
  assert.deepEqual(readFigure("rejection", "1+1"), { ok: true, value: 2 });
  assert.deepEqual(readFigure("rejection", "=1+1"), { ok: true, value: 2 });
  assert.deepEqual(readFigure("physical", " = 10 + 2.5 - 0.5 "), { ok: true, value: 12 });
  assert.deepEqual(readFigure("physical", "0.1+0.2"), { ok: true, value: 0.3 }, "no floating-point drift");
  assert.deepEqual(readFigure("receipt", "1.005+1.005"), { ok: true, value: 2.01 });
  assert.deepEqual(readFigure("sales", ""), { ok: true, value: null }, "blank leaves the cell blank");
  assert.deepEqual(readFigure("sales", "="), { ok: true, value: null });
});

test("typed figures: letters and broken sums are refused; negatives only where Vista has them", () => {
  for (const bad of ["abc", "1+", "1++1", "2x3"]) assert.equal(readFigure("physical", bad).ok, false, bad);
  assert.equal(readFigure("physical", "-1").ok, false, "a count cannot be negative");
  assert.equal(readFigure("rejection", "1-3").ok, false);
  assert.deepEqual(readFigure("adjustments", "-2"), { ok: true, value: -2 }, "Vista adjustments can be negative");
  assert.deepEqual(readFigure("vistaClosing", "1-3"), { ok: true, value: -2 });
  assert.deepEqual(readFigure("note", "  short  by   two "), { ok: true, value: "short by two" });
  assert.deepEqual(readFigure("note", "   "), { ok: true, value: null });
  assert.equal(readFigure("note", "x".repeat(201)).ok, false);
});

test("unchanged row: Received, Total, Vista closing and Variance as on the sheet", () => {
  const r = computeRow(src(), {});
  assert.equal(r.received, 6, "Received = Receipt + Transfers + Adjustments");
  assert.equal(r.total, 16, "Total (H) = Opening + Received");
  assert.equal(r.vistaClosing, 11);
  assert.equal(r.variance, -2, "Variance (M on the sheet) = Physical − Vista closing");
  assert.equal(toneOf(r), "short");
  assert.deepEqual(r.changed, []);
});

test("a Rejection edit replaces the staff's, which stays for reference", () => {
  const r = computeRow(src(), { [key("rejection", "VEG PUFF")]: 2 });
  assert.equal(r.staffRejection, 2);
  assert.equal(r.enteredRejection, 1);
  assert.deepEqual(rowField(r, "rejection"), { value: 2, original: 1, adjusted: true });
  assert.equal(r.vistaClosing, 11, "the staff's Rejection is in no formula");
});

test("an Opening edit moves Total, Vista closing, Variance and the colour", () => {
  const r = computeRow(src(), { [key("opening", "VEG PUFF")]: 8 });
  assert.equal(r.total, 14);
  assert.equal(r.vistaClosing, 9);
  assert.equal(r.variance, 0);
  assert.equal(toneOf(r), "even");
  assert.deepEqual(rowField(r, "opening"), { value: 8, original: 10, adjusted: true });
});

test("Transfers, Adjustments, Sales and Wastage edits move Received and the closing", () => {
  const adj: Adjustments = {
    [key("transfers", "VEG PUFF")]: 7.5, // +1.5
    [key("adjustments", "VEG PUFF")]: -0.5, // −0.5
    [key("sales", "VEG PUFF")]: 3, // −1 sold, so +1
    [key("wastage", "VEG PUFF")]: 2, // +1 wasted, so −1
  };
  const r = computeRow(src(), adj);
  assert.equal(r.received, 7);
  assert.equal(r.total, 17);
  assert.equal(r.vistaClosing, 12, "11 + 1.5 − 0.5 + 1 − 1");
  assert.equal(r.variance, -3);
});

test("a typed Vista closing wins over the worked-out one", () => {
  const r = computeRow(src(), { [key("opening", "VEG PUFF")]: 8, [key("vistaClosing", "VEG PUFF")]: 9.25 });
  assert.equal(r.vistaClosing, 9.25);
  assert.equal(r.variance, -0.25);
});

test("a Physical edit moves Variance and colour; a blank count is not compared", () => {
  assert.equal(toneOf(computeRow(src(), { [key("physical", "VEG PUFF")]: 12 })), "excess");
  const blank = computeRow(src(), { [key("physical", "VEG PUFF")]: null });
  assert.equal(blank.physical, null);
  assert.equal(blank.variance, null);
  assert.equal(blank.notCounted, true);
  assert.equal(toneOf(blank), "none");
});

test("Vista's own leftover (closing not equal to its parts) is kept when a figure moves", () => {
  // Vista says 11.5 although 10 + 6 − 4 − 1 = 11; an edit moves it by the change only.
  const r = computeRow(src({ vistaClosing: 11.5 }), { [key("sales", "VEG PUFF")]: 5 });
  assert.equal(r.vistaClosing, 10.5);
});

test("Complimentary and Return to store are kept as typed and in no formula; the note goes to Remarks", () => {
  const r = computeRow(src(), {
    [key("complimentary", "VEG PUFF")]: 2,
    [key("returnToStore", "VEG PUFF")]: 1,
    [key("note", "VEG PUFF")]: "two given to staff",
  });
  assert.equal(r.complimentary, 2);
  assert.equal(r.returnToStore, 1);
  assert.equal(r.note, "two given to staff");
  assert.equal(r.total, 16);
  assert.equal(r.vistaClosing, 11);
});

test("old uploads without the split show all of Received as Transfers", () => {
  const s = rowSource(vistaRow({ receipt: null, transfers: null, adjustments: null }), true);
  assert.equal(s.transfers, 6);
  const r = computeRow(s, {});
  assert.equal(r.received, 6);
  assert.equal(r.total, 16);
  assert.ok(r.flags.some((f) => f.startsWith("Older Vista upload")));
});

test("a Vista Receipt (B) other than 0 is still counted in Received and flagged", () => {
  const r = computeRow(src({ receipt: 2, transfers: 4, received: 6 }), {});
  assert.equal(r.received, 6);
  assert.ok(r.flags.some((f) => f.includes("Vista Receipt 2")));
});

test("saved changes read back: figures by field, negatives only for Vista fields, text only for notes", () => {
  assert.deepEqual(
    readAdjustments({
      "veg puff": 4,
      "rejection:veg puff": 2,
      "adjustments:veg puff": -1,
      "sales:veg puff": -1,
      "note:veg puff": "ok",
      "sales:samosa": "x",
    }),
    { "veg puff": 4, "rejection:veg puff": 2, "adjustments:veg puff": -1, "sales:veg puff": -1, "note:veg puff": "ok" },
  );
  assert.deepEqual(readAdjustments({ "veg puff": -1, "wastage:veg puff": -1 }), {});
});

test("tiles follow the edits", () => {
  const rows = [vistaRow(), vistaRow({ name: "SAMOSA", slNo: 2, physical: 11, variance: 0 })];
  const before = summarize(applyAdjustments(rows, {}, true));
  assert.deepEqual([before.short, before.even], [1, 1]);
  const after = summarize(applyAdjustments(rows, { [key("physical", "VEG PUFF")]: 11 }, true));
  assert.deepEqual([after.short, after.even], [0, 2]);
});

test("the overall sheet adds the locations' worked-out figures", () => {
  const gold = applyAdjustments([vistaRow()], { [key("opening", "VEG PUFF")]: 8 }, true);
  const lobby = applyAdjustments([vistaRow()], { [key("complimentary", "VEG PUFF")]: 1 }, true);
  const [all] = combineLocations([gold, lobby], { withVista: true, ready: true });
  assert.equal(all.opening, 18);
  assert.equal(all.received, 12);
  assert.equal(all.total, 30);
  assert.equal(all.vistaClosing, 20);
  assert.equal(all.physical, 18);
  assert.equal(all.variance, -2);
  assert.equal(all.complimentary, 1);
});

test("a locked sheet reads back with its figures; older snapshots get the new columns blank", () => {
  const snap = readSnapshot({ rows: [{ ...vistaRow(), staff: 9, adjusted: false }] }, 1);
  const [r] = snap?.rows ?? [];
  assert.ok(r);
  assert.equal(r.total, 16);
  assert.equal(r.complimentary, null);
  assert.equal(r.note, null);
  assert.deepEqual(r.changed, []);
});

test("the downloaded sheet carries the edits: Total and Variance results, Complimentary, Return to store and the note", async () => {
  const names = VISTA_PRODUCTS;
  const rows = applyAdjustments(
    names.map((name, i) =>
      name === "VEG PUFF"
        ? vistaRow()
        : {
            ...vistaRow({ name, slNo: i + 1, inReport: false }),
            opening: null,
            received: null,
            receipt: null,
            transfers: null,
            adjustments: null,
            sales: null,
            wastage: null,
            vistaClosing: null,
            physical: null,
            variance: null,
          },
    ),
    {
      [key("opening", "VEG PUFF")]: 8,
      [key("complimentary", "VEG PUFF")]: 1,
      [key("returnToStore", "VEG PUFF")]: 0.5,
      [key("note", "VEG PUFF")]: "checked",
    },
    true,
  );
  assert.equal(VISTA_GROUPS.length > 0, true);
  const buffer = await buildStockSheet({ sheetName: "Gold", location: "GOLD", date: "2026-12-13", staffNames: [], rows });
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
  const cell = (ref: string) => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>([\\s\\S]*?)</c>)`).exec(xml)?.[1] ?? "";
  const v = (ref: string) => /<v>([^<]*)<\/v>/.exec(cell(ref))?.[1];
  const r = FIRST_ROW + names.indexOf("VEG PUFF");
  assert.equal(v(`D${r}`), "8");
  assert.equal(v(`E${r}`), "6");
  assert.equal(v(`F${r}`), "1");
  assert.equal(v(`H${r}`), "14", "Total");
  assert.equal(v(`J${r}`), "9", "Vista closing follows the Opening edit");
  assert.equal(v(`K${r}`), "9");
  assert.equal(v(`M${r}`), "0", "Variance");
  assert.equal(v(`P${r}`), "0.5", "Return to store");
  assert.match(cell(`Q${r}`), /checked/);
});

const groupOf = (name: string) => VISTA_GROUPS.find((g) => g.products.includes(name))!.title;
const blankRow = (name: string, i: number): StockRow => ({
  ...vistaRow({ name, slNo: i + 1, inReport: false, group: groupOf(name) }),
  opening: null,
  received: null,
  receipt: null,
  transfers: null,
  adjustments: null,
  sales: null,
  wastage: null,
  vistaClosing: null,
  physical: null,
  variance: null,
});
const allRows = (edit: Partial<Record<string, Partial<StockRow>>> = {}) =>
  applyAdjustments(
    VISTA_PRODUCTS.map((name, i) => ({ ...blankRow(name, i), ...edit[name] })),
    {},
    true,
  );

test("each sheet shows its own products in its own order, numbered from 1", () => {
  const gold = sheetRows(SHEET_GROUPS.gold, allRows());
  assert.equal(gold.length, 43);
  for (const name of KITCHEN_ONLY_PRODUCTS) assert.ok(!gold.some((r) => r.name === name), name);
  assert.deepEqual(
    gold.map((r) => r.slNo),
    Array.from({ length: 43 }, (_, i) => i + 1),
  );

  const kitchen = sheetRows(SHEET_GROUPS.kitchen, allRows());
  assert.deepEqual(
    kitchen.map((r) => `${r.slNo} ${r.group} ${r.name}`),
    SHEET_GROUPS.kitchen.flatMap((g) => g.products.map((n) => `${g.title} ${n}`)).map((x, i) => `${i + 1} ${x}`),
  );
  assert.equal(kitchen[5].name, "PARATHA", "PARATHA after the burger box, as on the paper sheet");

  assert.equal(sheetRows(SHEET_GROUPS.overall, allRows()).length, 48);
});

test("a product off a sheet's list still shows there when it has a figure, so nothing is hidden", () => {
  const rows = allRows({ PARATHA: { physical: 3 }, "VEG PUFF": { inReport: true, opening: 2, vistaClosing: 2 } });
  const gold = sheetRows(SHEET_GROUPS.gold, rows);
  assert.equal(gold.length, 44);
  const paratha = gold.find((r) => r.name === "PARATHA")!;
  assert.equal(paratha.group, "Packing Items");
  assert.equal(paratha.slNo, 6 + 13 + 19 + 1, "at the end of its own group");
  assert.equal(gold.at(-1)!.name, "MEDIUM COVER");
  const kitchen = sheetRows(SHEET_GROUPS.kitchen, rows);
  assert.equal(kitchen.length, 18);
  assert.equal(kitchen.at(-1)!.name, "VEG PUFF");
  assert.equal(kitchen.at(-1)!.group, "Bakery Items", "a group the Kitchen sheet lacks is added at the end");
});

test("the Kitchen products work out exactly like the Vista Kitchen report (closing = opening + transfers − usage)", () => {
  const report: Record<string, [number, number, number, number]> = {
    PARATHA: [79, 65, 7, 137],
    "PIZZA BASE": [83, 0, 18, 65],
    "SANDWICH SLICE BREAD": [74, 195, 78, 191],
    "NEW BUN SPL": [31, 18, 6, 43],
    NACHOSPACK: [9, 80, 13, 76],
    "PRINTED FRIES PLATE": [194, 165, 107, 252],
  };
  const rows = sheetRows(
    SHEET_GROUPS.kitchen,
    allRows(
      Object.fromEntries(
        Object.entries(report).map(([name, [opening, transfers, sales, vistaClosing]]) => [
          name,
          { inReport: true, opening, received: transfers, receipt: 0, transfers, adjustments: 0, sales, wastage: 0, vistaClosing, physical: vistaClosing },
        ]),
      ),
    ),
  );
  for (const [name, [opening, transfers, sales, closing]] of Object.entries(report)) {
    const r = rows.find((x) => x.name === name)!;
    assert.equal(r.total, opening + transfers, `${name} total`);
    assert.equal(r.vistaClosing, closing, `${name} Vista closing`);
    assert.equal(r.total! - sales, closing, `${name}: Total − Sales is the Vista closing`);
    assert.equal(r.variance, 0, `${name} variance`);
    assert.equal(toneOf(r), "even");
  }
});

test("a sheet locked before the Kitchen products were added still reads back, the new products blank", () => {
  const old = VISTA_PRODUCTS.filter((n) => !KITCHEN_ONLY_PRODUCTS.includes(n)).map((name, i) => ({
    ...vistaRow({ name, slNo: i + 1 }),
    staff: 9,
    adjusted: false,
  }));
  const snap = readSnapshot({ rows: old, staffNames: [], counted: [] }, VISTA_PRODUCTS);
  assert.ok(snap);
  assert.equal(snap.rows.length, 48);
  const paratha = snap.rows.find((r) => r.name === "PARATHA")!;
  assert.equal(paratha.physical, null);
  assert.equal(paratha.vistaClosing, null);
  assert.equal(snap.rows.find((r) => r.name === "VEG PUFF")!.total, 16);
  // A product no longer on the list (its category taken off) is kept, after the list's products.
  const kept = readSnapshot({ rows: [...old.slice(1), { ...old[0], name: "NOT A PRODUCT" }] }, VISTA_PRODUCTS)!;
  assert.equal(kept.rows.length, 49);
  assert.equal(kept.rows.at(-1)!.name, "NOT A PRODUCT");
  assert.equal(kept.rows.find((r) => r.name === old[0].name)!.physical, null);
});

// Previous shift difference: the Vista opening is the previous shift's Vista closing, so a
// shortage or excess there shows again here unless the sheet's checkbox takes it off.

test("previous shift: Evening follows today's Morning; Morning and Full day follow yesterday's Evening", () => {
  assert.deepEqual(previousShift("2026-12-14", "evening"), { date: "2026-12-14", period: "morning" });
  assert.deepEqual(previousShift("2026-12-14", "morning"), { date: "2026-12-13", period: "evening" });
  assert.deepEqual(previousShift("2026-12-14", "day"), { date: "2026-12-13", period: "evening" });
  assert.deepEqual(previousShift("2027-01-01", "morning"), { date: "2026-12-31", period: "evening" });
  assert.deepEqual(previousShift("2028-03-01", "day"), { date: "2028-02-29", period: "evening" });
});

test("previous shift: shortages and excesses carry, from the raw variance even when that sheet carried too", () => {
  const prev = differencesOf([
    { name: "VEG PUFF", rawVariance: -2, variance: 0 },
    { name: "COKE", rawVariance: 3, variance: 3 },
    { name: "POPCORN", rawVariance: 0, variance: 0 },
    { name: "NACHOS", rawVariance: null, variance: null },
    // Saved before the column existed: no rawVariance, its variance was raw.
    { name: "PEPSI", variance: -0.5 } as { name: string; rawVariance: number | null; variance: number | null },
  ]);
  assert.deepEqual(Object.fromEntries(prev), { "veg puff": -2, coke: 3, pepsi: -0.5 });
  assert.equal(carryShortage(applyAdjustments([vistaRow()], {}, true), prev, false)[0].prevShortage, -2, "matched by name");
});

// The previous shift with VEG PUFF short by `qty` (negative).
const lastShift = (qty: number) => differencesOf([{ name: "VEG PUFF", rawVariance: qty, variance: qty }]);

test("previous shift: unticked shows the shortage and leaves Variance alone; ticked takes it off, exactly", () => {
  const rows = applyAdjustments([vistaRow(), vistaRow({ name: "COKE", slNo: 2 })], {}, true);
  const prev = lastShift(-2);
  const [off, offCoke] = carryShortage(rows, prev, false);
  assert.equal(off.prevShortage, -2);
  assert.equal(off.variance, -2, "unticked: the overall variance");
  assert.equal(off.rawVariance, -2);
  assert.equal(toneOf(off), "short");
  assert.equal(offCoke.prevShortage, null, "no difference last shift: blank");
  const [on, onCoke] = carryShortage(rows, prev, true);
  assert.equal(on.variance, 0, "ticked: −2 − (−2)");
  assert.equal(on.rawVariance, -2, "the raw variance is kept");
  assert.equal(toneOf(on), "even");
  assert.equal(onCoke.variance, -2, "nothing to take off");
  const [tiny] = carryShortage(rows, lastShift(-0.1), true);
  assert.equal(tiny.variance, -1.9, "no floating-point drift");
  const [blank] = carryShortage(applyAdjustments([vistaRow({ physical: null, variance: null })], {}, true), prev, true);
  assert.equal(blank.variance, null, "a blank count is still not compared");
  assert.equal(blank.prevShortage, -2);
});

test("previous shift: the overall sheet takes off only the differences of the locations that carry", () => {
  const gold = carryShortage(applyAdjustments([vistaRow()], {}, true), lastShift(-2), true);
  const lobby = carryShortage(applyAdjustments([vistaRow()], {}, true), lastShift(-1), false);
  const [mixed] = combineLocations([gold, lobby], { withVista: true, ready: true, carry: [true, false] });
  assert.equal(mixed.rawVariance, -4);
  assert.equal(mixed.prevShortage, -2, "only Gold's");
  assert.equal(mixed.variance, -2);
  const [none] = combineLocations([gold, lobby], { withVista: true, ready: true, carry: [false, false] });
  assert.equal(none.prevShortage, -3, "none carry: every location's, shown only");
  assert.equal(none.variance, -4);
});

test("previous shift: a locked sheet reads back its raw variance, shortage and checkbox; older ones carry nothing", () => {
  const row = { ...vistaRow(), staff: 9, adjusted: false, rawVariance: -2, prevShortage: -2, variance: 0 };
  const snap = readSnapshot({ rows: [row], carry: true }, 1);
  assert.equal(snap?.carry, true);
  assert.equal(snap?.rows[0].rawVariance, -2);
  assert.equal(snap?.rows[0].prevShortage, -2);
  assert.equal(snap?.rows[0].variance, 0);
  const old = readSnapshot({ rows: [{ ...vistaRow(), staff: 9, adjusted: false }] }, 1);
  assert.ok(!old?.carry);
  assert.equal(old?.rows[0].rawVariance, -2);
  assert.equal(old?.rows[0].prevShortage, null);
});

// One product through several shifts: Vista closing and Physical each shift, ticked.
function shifts(steps: { vista: number; physical: number }[]) {
  let prev = new Map<string, number>();
  return steps.map(({ vista, physical }) => {
    const [row] = carryShortage(applyAdjustments([vistaRow({ vistaClosing: vista, physical, variance: physical - vista })], {}, true), prev, true);
    prev = differencesOf([row]);
    return { carried: row.prevShortage, variance: row.variance };
  });
}

test("previous shift: a shortage carries whole until Vista is corrected; each shift shows only its own change", () => {
  // 5 missing in shift 1, 3 more in shift 2, none in shift 3, 2 more in shift 4.
  const r = shifts([
    { vista: 100, physical: 95 },
    { vista: 80, physical: 72 },
    { vista: 60, physical: 52 },
    { vista: 40, physical: 30 },
  ]);
  assert.deepEqual(r, [
    { carried: null, variance: -5 },
    { carried: -5, variance: -3 },
    { carried: -8, variance: 0 },
    { carried: -8, variance: -2 },
  ]);
});

test("previous shift: a miscount corrects itself; an excess carries so a later loss is not hidden", () => {
  // Shift 1 counts 5 short by mistake; shift 2 counts right: +5 shows, then nothing carries.
  assert.deepEqual(
    shifts([
      { vista: 100, physical: 95 },
      { vista: 80, physical: 80 },
      { vista: 60, physical: 60 },
    ]),
    [
      { carried: null, variance: -5 },
      { carried: -5, variance: 5 },
      { carried: null, variance: 0 },
    ],
  );
  // Vista 2 too low in shift 1, 3 go missing in shift 2: shift 2 is 3 short, not 1.
  assert.deepEqual(
    shifts([
      { vista: 100, physical: 102 },
      { vista: 80, physical: 79 },
      { vista: 60, physical: 59 },
    ]),
    [
      { carried: null, variance: 2 },
      { carried: 2, variance: -3 },
      { carried: -1, variance: 0 },
    ],
  );
});

test("previous shift: the download has Prev. Shift Difference before Variance; ticked, Variance is K − J − L", async () => {
  const names = VISTA_PRODUCTS;
  const rows = carryShortage(
    applyAdjustments(
      names.map((name, i) =>
        name === "VEG PUFF"
          ? vistaRow()
          : {
              ...vistaRow({ name, slNo: i + 1, inReport: false }),
              opening: null,
              received: null,
              receipt: null,
              transfers: null,
              adjustments: null,
              sales: null,
              wastage: null,
              vistaClosing: null,
              physical: null,
              variance: null,
            },
      ),
      {},
      true,
    ),
    lastShift(-2),
    true,
  );
  const sheet = async (carry: boolean) => {
    const buffer = await buildStockSheet({ sheetName: "Gold", location: "GOLD", date: "2026-12-13", staffNames: [], rows, carry });
    const xml = await (await JSZip.loadAsync(buffer)).file("xl/worksheets/sheet1.xml")!.async("string");
    const cell = (ref: string) => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>([\\s\\S]*?)</c>)`).exec(xml)?.[1] ?? "";
    return { xml, cell, v: (ref: string) => /<v>([^<]*)<\/v>/.exec(cell(ref))?.[1] };
  };
  const r = FIRST_ROW + names.indexOf("VEG PUFF");
  const on = await sheet(true);
  assert.match(on.cell("L3"), /Prev\. Shift Difference/);
  assert.match(on.cell("M3"), /Variance/);
  assert.equal(on.v(`L${r}`), "-2");
  assert.match(on.cell(`M${r}`), new RegExp(`<f>[^<]*-IF\\(J${r}="",0,J${r}\\)-IF\\(L${r}="",0,L${r}\\)\\)</f>`));
  assert.equal(on.v(`M${r}`), "0", "−2 − (−2)");
  assert.equal(on.cell(`L${r + 1}`).includes("<v>"), false, "no shortage last shift: blank");

  const off = await sheet(false);
  assert.match(off.cell("L3"), /Prev\. Shift Difference/, "unticked: the column is still shown");
  assert.equal(off.v(`L${r}`), "-2");
  assert.doesNotMatch(off.cell(`M${r}`), /L\d+/, "unticked: Variance is K − J");
  assert.equal(off.v(`M${r}`), "-2");
});

test("overall variance: each location's share adds up to it, with the ticked shortages taken off where they are", () => {
  const gold = carryShortage(applyAdjustments([vistaRow({ physical: 12, variance: 1 })], {}, true), lastShift(-2), true);
  const lobby = carryShortage(applyAdjustments([vistaRow({ physical: 10, variance: -1 })], {}, true), lastShift(-1), false);
  const kitchen = applyAdjustments([vistaRow({ physical: null, vistaClosing: null, variance: null, inReport: false })], {}, true);
  const labels = ["Gold", "Lobby + Lounge", "Kitchen"];
  const [mixed] = combineLocations([gold, lobby, kitchen], { withVista: true, ready: true, carry: [true, false, false], labels });
  assert.equal(mixed.variance, 2, "(12 + 10) − (11 + 11) − (−2)");
  assert.deepEqual(
    mixed.parts?.map((p) => [p.location, p.physical, p.vistaClosing, p.prevShortage, p.variance]),
    [
      ["Gold", 12, 11, -2, 3],
      ["Lobby + Lounge", 10, 11, null, -1],
    ],
    "Kitchen has no figure for it, so it is left out; Lobby's box is off, so nothing is taken off there",
  );
  assert.equal(
    mixed.parts!.reduce((a, p) => a + p.variance, 0),
    mixed.variance,
  );
  assert.equal(mixed.parts![0].variance, gold[0].variance, "the share is the location's own variance");
  assert.equal(varianceSummary(mixed.parts!), "Excess 3 in Gold, short 1 in Lobby + Lounge");

  const [none] = combineLocations([gold, lobby, kitchen], { withVista: true, ready: true, carry: [false, false, false], labels });
  assert.deepEqual(
    none.parts?.map((p) => [p.prevShortage, p.variance]),
    [
      [null, 1],
      [null, -1],
    ],
    "no box ticked: nothing taken off",
  );
  assert.equal(none.variance, 0);
  assert.equal(varianceSummary(none.parts!), "Excess 1 in Gold, short 1 in Lobby + Lounge");
  assert.equal(varianceSummary([{ location: "Gold", variance: 0 }]), "Balanced in every location");
});

test("overall variance: a location not counted counts its Vista closing as short; no Vista, no breakdown", () => {
  const gold = applyAdjustments([vistaRow({ physical: 11, variance: 0 })], {}, true);
  const lobby = applyAdjustments([vistaRow({ physical: null, variance: null })], {}, true);
  const [all] = combineLocations([gold, lobby], { withVista: true, ready: true, labels: ["Gold", "Lobby + Lounge"] });
  assert.equal(all.variance, -11);
  assert.deepEqual(
    all.parts?.map((p) => [p.location, p.physical, p.variance]),
    [
      ["Gold", 11, 0],
      ["Lobby + Lounge", null, -11],
    ],
  );
  assert.equal(varianceSummary(all.parts!), "Short 11 in Lobby + Lounge");
  const [noVista] = combineLocations([gold, lobby], { withVista: false, ready: true });
  assert.equal(noVista.variance, null);
  assert.deepEqual(noVista.parts, []);
});
