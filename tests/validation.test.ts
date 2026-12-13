import { test } from "node:test";
import assert from "node:assert/strict";
import { isWeakPin, pinSchema } from "../src/lib/validation";

test("isWeakPin refuses repeats, runs, pairs, years and very common PINs", () => {
  for (const pin of ["0000", "1111", "1234", "9876", "1212", "4545", "1998", "2024", "2580", "1122"]) assert.equal(isWeakPin(pin), true, pin);
  for (const pin of ["5831", "4071", "8264", "3092"]) assert.equal(isWeakPin(pin), false, pin);
});

test("pinSchema takes four digits that are not weak", () => {
  assert.equal(pinSchema.safeParse("5831").success, true);
  assert.equal(pinSchema.safeParse("1212").success, false);
  assert.equal(pinSchema.safeParse("583").success, false);
  assert.equal(pinSchema.safeParse("58a1").success, false);
});
