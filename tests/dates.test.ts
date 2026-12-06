import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, daySpan, eachDay, formatDate, formatDateTime, getBusinessDate, isIsoDate } from "../src/lib/dates.ts";

test("business date uses Asia/Kolkata with a 04:00 cut-over", () => {
  // 2026-12-06 10:00 IST
  assert.equal(getBusinessDate(new Date("2026-12-06T04:30:00Z")), "2026-12-06");
  // 2026-12-07 01:30 IST → still the 6th's business day (late show closing)
  assert.equal(getBusinessDate(new Date("2026-12-06T20:00:00Z")), "2026-12-06");
  // 2026-12-07 04:00 IST → new business day
  assert.equal(getBusinessDate(new Date("2026-12-06T22:30:00Z")), "2026-12-07");
  // 23:59 UTC is already the next morning in India
  assert.equal(getBusinessDate(new Date("2026-12-06T23:59:00Z")), "2026-12-07");
});

test("Indian DD-MM-YYYY display", () => {
  assert.equal(formatDate("2026-12-06"), "06-12-2026");
  assert.match(formatDateTime(new Date("2026-12-06T04:30:00Z")), /^06-12-2026, 10:00 am$/i);
});

test("date validation and arithmetic", () => {
  assert.ok(isIsoDate("2024-02-29"));
  assert.ok(!isIsoDate("2026-02-29"));
  assert.ok(!isIsoDate("06-12-2026"));
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(daySpan("2026-12-01", "2026-12-06"), 6);
  assert.deepEqual(eachDay("2026-02-27", "2026-03-01"), ["2026-02-27", "2026-02-28", "2026-03-01"]);
});
