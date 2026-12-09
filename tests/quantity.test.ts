import { test } from "node:test";
import assert from "node:assert/strict";
import { available, formatQuantity, parseAdjustment, parseQuantity, sameQuantity, stockReduction, parseOptionalQuantity } from "../src/lib/quantity.ts";

test("parseQuantity accepts zero, integers and up to 3 decimals", () => {
  assert.deepEqual(parseQuantity("0"), { ok: true, value: 0 });
  assert.deepEqual(parseQuantity(" 100 "), { ok: true, value: 100 });
  assert.deepEqual(parseQuantity("2.125"), { ok: true, value: 2.125 });
});

test("parseQuantity rejects negatives, blanks, junk and >3 decimals", () => {
  assert.equal(parseQuantity("-1").ok, false);
  assert.equal(parseQuantity("").ok, false);
  assert.equal(parseQuantity("abc").ok, false);
  assert.equal(parseQuantity("1e3").ok, false);
  assert.equal(parseQuantity("1.2345").ok, false);
  assert.equal(parseQuantity("9999999999").ok, false);
  assert.equal(parseQuantity(undefined).ok, false);
});

test("parseAdjustment allows negatives", () => {
  assert.deepEqual(parseAdjustment("-5"), { ok: true, value: -5 });
});

test("stock reduction = opening + adjustment - closing, without float drift", () => {
  assert.equal(stockReduction(100, 75), 25);
  assert.equal(stockReduction(50, 35), 15);
  assert.equal(stockReduction(0.3, 0.1), 0.2);
  assert.equal(stockReduction(10, 12, 5), 3);
  assert.equal(available(1.1, 2.2), 3.3);
  assert.ok(sameQuantity(0.1 + 0.2, 0.3));
});

test("formatQuantity trims trailing zeros", () => {
  assert.equal(formatQuantity("75.000"), "75");
  assert.equal(formatQuantity("2.500"), "2.5");
  assert.equal(formatQuantity(null), "—");
});

test("quantities can be written as sums and differences", () => {
  assert.deepEqual(parseQuantity("10+2"), { ok: true, value: 12 });
  assert.deepEqual(parseQuantity("10-2"), { ok: true, value: 8 });
  assert.deepEqual(parseQuantity(" 5 + 5 - 1.5 "), { ok: true, value: 8.5 });
  assert.deepEqual(parseQuantity("0.1+0.2"), { ok: true, value: 0.3 });
  assert.deepEqual(parseQuantity("10−2"), { ok: true, value: 8 });
  assert.deepEqual(parseQuantity("+4"), { ok: true, value: 4 });
  assert.deepEqual(parseQuantity("2-2"), { ok: true, value: 0 });
});

test("bad expressions are rejected with a helpful error", () => {
  assert.deepEqual(parseQuantity("10+"), { ok: false, error: "Finish the sum" });
  assert.deepEqual(parseQuantity("2-5"), { ok: false, error: "Cannot be negative" });
  assert.equal(parseQuantity("10++2").ok, false);
  assert.equal(parseQuantity("10*2").ok, false);
  assert.equal(parseQuantity("1.2345+1").ok, false);
  assert.equal(parseQuantity("-").ok, false);
  assert.deepEqual(parseAdjustment("-5+2"), { ok: true, value: -3 });
});

test("optional quantity: blank is not counted (null), never zero", () => {
  assert.deepEqual(parseOptionalQuantity(""), { ok: true, value: null });
  assert.deepEqual(parseOptionalQuantity("   "), { ok: true, value: null });
  assert.deepEqual(parseOptionalQuantity(undefined), { ok: true, value: null });
  assert.deepEqual(parseOptionalQuantity("0"), { ok: true, value: 0 });
  assert.deepEqual(parseOptionalQuantity("10+2"), { ok: true, value: 12 });
  assert.equal(parseOptionalQuantity("abc").ok, false);
  assert.equal(parseOptionalQuantity("-1").ok, false);
});
