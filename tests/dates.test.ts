import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, BUSINESS_DAY_START_HOUR, daySpan, eachDay, formatDate, formatDateTime, getBusinessDate, isIsoDate } from "../src/lib/dates.ts";

test("business date uses Asia/Kolkata with a 06:00 cut-over, like Vista's reports", () => {
  assert.equal(BUSINESS_DAY_START_HOUR, 6);
  // 2026-12-06 10:00 IST
  assert.equal(getBusinessDate(new Date("2026-12-06T04:30:00Z")), "2026-12-06");
  // 2026-12-07 01:30 IST → still the 6th's business day (late show closing)
  assert.equal(getBusinessDate(new Date("2026-12-06T20:00:00Z")), "2026-12-06");
  // 2026-12-07 04:00 and 05:59 IST → still the 6th (the night shift's closing)
  assert.equal(getBusinessDate(new Date("2026-12-06T22:30:00Z")), "2026-12-06");
  assert.equal(getBusinessDate(new Date("2026-12-07T00:29:00Z")), "2026-12-06");
  // 2026-12-07 06:00 IST → new business day
  assert.equal(getBusinessDate(new Date("2026-12-07T00:30:00Z")), "2026-12-07");
});

test("a Vista report for 13 Dec 6 AM till 14 Dec 6 AM is the 13th until 6 AM on the 14th", () => {
  // Uploaded at 02:00 or 05:45 IST on the 14th: today's business date is still the 13th.
  assert.equal(getBusinessDate(new Date("2026-12-13T20:30:00Z")), "2026-12-13");
  assert.equal(getBusinessDate(new Date("2026-12-14T00:15:00Z")), "2026-12-13");
  // From 06:00 IST on the 14th the page opens on the 14th.
  assert.equal(getBusinessDate(new Date("2026-12-14T00:30:00Z")), "2026-12-14");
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
