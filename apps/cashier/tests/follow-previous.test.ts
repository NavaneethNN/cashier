import { test } from "node:test";
import assert from "node:assert/strict";
import { followPrevious, withShortage, type ClosingRow } from "../src/lib/closing-sheet";
import { vistaKey } from "../src/lib/vista-products";

const row = (name: string, raw: number | null, prev: number | null, carry: boolean): ClosingRow =>
  withShortage({ name, rawVariance: raw, variance: raw, prevShortage: null, flags: [] } as unknown as ClosingRow, prev, carry);

test("a locked row keeps its figures when the previous shift is unchanged", () => {
  const r = row("PUFF", 0, -3, true);
  assert.equal(followPrevious([r], new Map([[vistaKey("PUFF"), -3]]), true)[0], r);
});

test("a corrected previous shift moves Prev. shift (and, with the checkbox on, the variance)", () => {
  const [on] = followPrevious([row("PUFF", 0, -3, true)], new Map([[vistaKey("PUFF"), -1]]), true);
  assert.deepEqual([on.prevShortage, on.variance, on.flags], [-1, 1, ["Prev. shift difference was -3 when the sheet was locked"]]);
  const [off] = followPrevious([row("PUFF", -2, -3, false)], new Map(), false);
  assert.deepEqual([off.prevShortage, off.variance, off.flags], [null, -2, ["Prev. shift difference was -3 when the sheet was locked"]]);
});

test("a second correction replaces the note, keeping what it was when locked", () => {
  const [once] = followPrevious([row("PUFF", 0, null, true)], new Map([[vistaKey("PUFF"), 2]]), true);
  assert.deepEqual(once.flags, ["Prev. shift difference was blank when the sheet was locked"]);
});
