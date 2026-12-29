import { test } from "node:test";
import assert from "node:assert/strict";
import { addFlash, flashKey, liveChanges, liveSheets } from "../src/lib/closing-live";
import {
  checkDelay,
  LIVE_CHECK_MS,
  LIVE_PAUSE_AFTER_MS,
  LIVE_PUSHED_CHECK_MS,
  LIVE_SLOW_AFTER_MS,
  LIVE_SLOW_CHECK_MS,
  nextCheckDelay,
} from "@kg/ui/hooks/live-refresh";
import { previousPeriods, SHEET_PRODUCT_KEYS, SHIFT_WISE, type StockPlan } from "../src/lib/operation-mode";
import type { VistaPeriod } from "../src/lib/vista-period";

test("live checks: every 3 s, every 15 s after 10 idle minutes, none after 30", () => {
  assert.equal(checkDelay(0), LIVE_CHECK_MS);
  assert.equal(LIVE_CHECK_MS, 3_000);
  assert.equal(checkDelay(LIVE_SLOW_AFTER_MS - 1), LIVE_CHECK_MS);
  assert.equal(checkDelay(LIVE_SLOW_AFTER_MS), LIVE_SLOW_CHECK_MS);
  assert.equal(checkDelay(LIVE_PAUSE_AFTER_MS - 1), LIVE_SLOW_CHECK_MS);
  assert.equal(checkDelay(LIVE_PAUSE_AFTER_MS), null);
  assert.equal(checkDelay(24 * 60 * 60_000), null);
});

test("live checks with push updates: the timer is only a 30 s safety net; keepAlive screens never stop", () => {
  assert.equal(nextCheckDelay(0, undefined, false), LIVE_CHECK_MS);
  assert.equal(nextCheckDelay(0, 8_000, true), LIVE_PUSHED_CHECK_MS);
  assert.equal(nextCheckDelay(LIVE_PAUSE_AFTER_MS, 8_000, false), 8_000);
  assert.equal(nextCheckDelay(LIVE_PAUSE_AFTER_MS, 8_000, true), LIVE_PUSHED_CHECK_MS);
  assert.equal(nextCheckDelay(LIVE_PAUSE_AFTER_MS, 60_000, true), 60_000);
  assert.equal(nextCheckDelay(LIVE_PAUSE_AFTER_MS, undefined, true), null);
});

const key = (s: { date: string; period: VistaPeriod }) => `${s.date}:${s.period}`;

test("live sheets: the period's own and the previous shift's, shift-wise and day-wise", () => {
  assert.deepEqual(liveSheets("2026-12-25", "morning").map(key), ["2026-12-25:morning", "2026-12-24:evening", "2026-12-24:morning"]);
  assert.deepEqual(liveSheets("2026-12-25", "evening").map(key), ["2026-12-25:evening", "2026-12-25:morning", "2026-12-24:evening"]);
  // Shift-wise, the full day follows yesterday's Evening sheet; day-wise, yesterday's full day.
  assert.deepEqual(liveSheets("2026-12-25", "day").map(key), ["2026-12-25:day", "2026-12-24:evening", "2026-12-24:day"]);
  // Across a month and a year.
  assert.deepEqual(liveSheets("2027-01-01", "morning").map(key), ["2027-01-01:morning", "2026-12-31:evening", "2026-12-31:morning"]);
});

test("live sheets cover the previous shifts of every operation (Prev. shift difference)", () => {
  const plans: StockPlan[] = [
    SHIFT_WISE,
    { mode: "day", common: new Set() },
    { mode: "day", common: new Set(SHEET_PRODUCT_KEYS) },
    { mode: "day", common: new Set([SHEET_PRODUCT_KEYS[0]]) },
  ];
  for (const period of ["morning", "evening", "day"] as const) {
    const watched = new Set(liveSheets("2026-12-25", period).map(key));
    assert.ok(watched.has(`2026-12-25:${period}`));
    for (const plan of plans)
      for (const p of previousPeriods(plan, "2026-12-25", period)) assert.ok(watched.has(key(p)), `${period}: ${key(p)} (${plan.mode})`);
  }
});

const row = (
  name: string,
  f: Partial<{
    staff: number | null;
    enteredReceipt: number | null;
    enteredRejection: number | null;
    physicalOpening: number | null;
    physical: number | null;
  }> = {},
) => ({
  name,
  staff: null,
  enteredReceipt: null,
  enteredRejection: null,
  physicalOpening: null,
  physical: null,
  ...f,
});

test("live changes: staff counts, Receipt, Rejection and the physical opening, by product", () => {
  const before = [row("VEG PUFF", { staff: 7, physicalOpening: 10 }), row("EGG PUFF"), row("SAMOSA", { enteredReceipt: 4, enteredRejection: 1 })];
  assert.equal(liveChanges(before, before).size, 0);
  const after = [
    row("VEG PUFF", { staff: 8, physicalOpening: 10 }), // recounted
    row("EGG PUFF", { staff: 5 }), // its section submitted
    row("SAMOSA", { enteredReceipt: 6, enteredRejection: 1, physicalOpening: 3 }),
  ];
  assert.deepEqual(
    [...liveChanges(before, after)],
    [
      ["VEG PUFF", ["physical"]],
      ["EGG PUFF", ["physical"]],
      ["SAMOSA", ["receipt", "opening"]],
    ],
  );
  // A count taken back out (an entry reopened and cleared) is a change too.
  assert.deepEqual(
    [...liveChanges(after, before)].map(([n]) => n),
    ["VEG PUFF", "EGG PUFF", "SAMOSA"],
  );
});

test("live changes: not the sheet's own changes, not rounding noise, not new products", () => {
  // The admin changed Physical closing: the staff count under it is the same.
  assert.equal(liveChanges([row("VEG PUFF", { staff: 7, physical: 7 })], [row("VEG PUFF", { staff: 7, physical: 9 })]).size, 0);
  assert.equal(liveChanges([row("A", { staff: 0.1 + 0.2 })], [row("A", { staff: 0.3 })]).size, 0);
  assert.deepEqual([...liveChanges([row("A", { staff: 1.234 })], [row("A", { staff: 1.235 })])], [["A", ["physical"]]]);
  assert.equal(liveChanges([row("A")], [row("A"), row("B", { staff: 4 })]).size, 0);
});

test("highlights: a new change restarts its cells and keeps the others", () => {
  const first = addFlash(null, new Map([["VEG PUFF", ["physical"] as const]]));
  assert.equal(first.n, 1);
  assert.deepEqual([...first.cells], [[flashKey("VEG PUFF", "physical"), 1]]);
  const second = addFlash(first, new Map([["EGG PUFF", ["receipt", "opening"] as const]]));
  assert.equal(second.n, 2);
  assert.equal(second.cells.get(flashKey("VEG PUFF", "physical")), 1);
  assert.equal(second.cells.get(flashKey("EGG PUFF", "receipt")), 2);
  assert.equal(second.cells.get(flashKey("EGG PUFF", "opening")), 2);
  const third = addFlash(second, new Map([["VEG PUFF", ["physical"] as const]]));
  assert.equal(third.cells.get(flashKey("VEG PUFF", "physical")), 3);
  assert.equal(first.cells.size, 1, "earlier highlights are not changed");
});

test("checkDelay: a page that checks less often keeps its own pace, and slows no faster than others", () => {
  assert.equal(checkDelay(0, 10_000), 10_000);
  assert.equal(checkDelay(LIVE_SLOW_AFTER_MS, 10_000), LIVE_SLOW_CHECK_MS);
  assert.equal(checkDelay(LIVE_SLOW_AFTER_MS, 20_000), 20_000);
  assert.equal(checkDelay(LIVE_PAUSE_AFTER_MS, 10_000), null);
});
