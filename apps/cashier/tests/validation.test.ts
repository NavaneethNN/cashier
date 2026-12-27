import { test } from "node:test";
import assert from "node:assert/strict";
import { pinSchema } from "../src/lib/validation";

test("pinSchema accepts any 4 digits, including easy ones", () => {
  for (const pin of ["0000", "1111", "1234", "9876", "1212", "2024", "5831"]) assert.equal(pinSchema.safeParse(pin).success, true, pin);
});

test("pinSchema refuses anything that is not exactly 4 digits", () => {
  for (const pin of ["", "123", "12345", "12a4", " 1234", "12.4"]) assert.equal(pinSchema.safeParse(pin).success, false, JSON.stringify(pin));
});
