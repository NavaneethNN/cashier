import { test } from "node:test";
import assert from "node:assert/strict";
import {
  currentResult,
  type HistoryDay,
  historyRange,
  lockedResult,
  monthEnd,
  monthName,
  monthStart,
  rangeQuery,
  summarizeByPerson,
  summarizeHistory,
} from "../src/lib/cash-history";
import { declaresCash, isStaffRole } from "../src/lib/roles";

const day = (over: Partial<HistoryDay>): HistoryDay => ({
  userId: "u1",
  businessDate: "2026-12-10",
  status: "LOCKED",
  cash: 100_00,
  card: 50_00,
  vistaCash: 100_00,
  vistaCard: 50_00,
  ...over,
});

test("lockedResult: only locked days with both Vista figures have a final result", () => {
  assert.deepEqual(lockedResult(day({ cash: 90_00 })), { cashDiff: -10_00, cardDiff: 0, overall: -10_00 });
  assert.equal(lockedResult(day({ status: "SUBMITTED" })), null);
  assert.equal(lockedResult(day({ status: "LOCK_PENDING" })), null);
  assert.equal(lockedResult(day({ vistaCard: null })), null);
  assert.equal(lockedResult(day({ status: null })), null);
});

test("currentResult: the admin sees the result so far before the lock", () => {
  assert.deepEqual(currentResult(day({ status: "SUBMITTED", card: 60_00 })), { cashDiff: 0, cardDiff: 10_00, overall: 10_00 });
  assert.equal(currentResult(day({ status: null })), null);
  assert.equal(currentResult(day({ vistaCash: null })), null);
});

test("summarizeHistory: shortage and excess days add up over locked days only", () => {
  const s = summarizeHistory([
    day({ businessDate: "2026-12-01", cash: 80_00 }), // ₹20 short
    day({ businessDate: "2026-12-02", cash: 95_00, card: 55_00 }), // cash −5, card +5: balanced overall
    day({ businessDate: "2026-12-03", card: 80_00 }), // ₹30 excess
    day({ businessDate: "2026-12-04", cash: 70_00 }), // ₹30 short
    day({ businessDate: "2026-12-05", status: "SUBMITTED", cash: 0 }), // waiting: not counted
    day({ businessDate: "2026-12-06", status: null, cash: 0, card: 0 }), // in Vista, never declared
  ]);
  assert.equal(s.declared, 5);
  assert.equal(s.locked, 4);
  assert.equal(s.waiting, 1);
  assert.equal(s.notDeclared, 1);
  assert.equal(s.shortDays, 2);
  assert.equal(s.excessDays, 1);
  assert.equal(s.balancedDays, 1);
  assert.equal(s.shortage, 50_00);
  assert.equal(s.excess, 30_00);
  assert.equal(s.net, -20_00);
  assert.equal(s.cashNet, -55_00);
  assert.equal(s.cardNet, 35_00);
  assert.equal(s.declaredCash, 80_00 + 95_00 + 100_00 + 70_00 + 0);
  assert.equal(s.declaredCard, 50_00 + 55_00 + 80_00 + 50_00 + 50_00);
});

test("summarizeHistory: nothing to add up", () => {
  const s = summarizeHistory([]);
  assert.equal(s.declared, 0);
  assert.equal(s.locked, 0);
  assert.equal(s.net, 0);
});

test("summarizeByPerson: one summary per person", () => {
  const m = summarizeByPerson([day({ userId: "a", cash: 90_00 }), day({ userId: "b" }), day({ userId: "a", businessDate: "2026-12-11", cash: 95_00 })]);
  assert.equal(m.size, 2);
  assert.equal(m.get("a")!.shortage, 15_00);
  assert.equal(m.get("a")!.shortDays, 2);
  assert.equal(m.get("b")!.balancedDays, 1);
});

test("month helpers", () => {
  assert.equal(monthStart("2026-12-16"), "2026-12-01");
  assert.equal(monthEnd("2026-12-16"), "2026-12-31");
  assert.equal(monthEnd("2028-02-10"), "2028-02-29");
  assert.equal(monthEnd("2026-02-10"), "2026-02-28");
  assert.equal(monthName("2026-12-16"), "December 2026");
});

test("historyRange: this month so far by default", () => {
  const r = historyRange({}, "2026-12-16");
  assert.deepEqual([r.preset, r.from, r.to, r.label], ["month", "2026-12-01", "2026-12-16", "December 2026 so far"]);
  assert.equal(historyRange({ range: "nonsense" }, "2026-12-16").preset, "month");
});

test("historyRange: today, yesterday and last month (across a year)", () => {
  assert.deepEqual([historyRange({ range: "today" }, "2026-12-16").from, historyRange({ range: "today" }, "2026-12-16").to], ["2026-12-16", "2026-12-16"]);
  const y = historyRange({ range: "yesterday" }, "2027-01-01");
  assert.deepEqual([y.from, y.to], ["2026-12-31", "2026-12-31"]);
  const lm = historyRange({ range: "last-month" }, "2027-01-15");
  assert.deepEqual([lm.from, lm.to, lm.label], ["2026-12-01", "2026-12-31", "December 2026"]);
});

test("historyRange: one day and custom dates, never past today, ordered and capped", () => {
  const d = historyRange({ range: "day", date: "2026-12-05" }, "2026-12-16");
  assert.deepEqual([d.from, d.to], ["2026-12-05", "2026-12-05"]);
  assert.equal(historyRange({ range: "day", date: "2027-01-01" }, "2026-12-16").from, "2026-12-16");
  assert.equal(historyRange({ range: "day", date: "bad" }, "2026-12-16").from, "2026-12-16");

  const c = historyRange({ range: "custom", from: "2026-12-10", to: "2026-12-02" }, "2026-12-16");
  assert.deepEqual([c.from, c.to, c.clamped], ["2026-12-02", "2026-12-10", false]);
  assert.equal(historyRange({ range: "custom", from: "2026-12-01", to: "2027-03-01" }, "2026-12-16").to, "2026-12-16");

  const long = historyRange({ range: "custom", from: "2026-01-01", to: "2026-12-16" }, "2026-12-16");
  assert.equal(long.clamped, true);
  assert.equal(long.to, "2026-12-16");
  assert.equal(long.from, "2026-09-15"); // the last 93 days
});

test("rangeQuery reopens the same range", () => {
  const today = "2026-12-16";
  for (const params of [{}, { range: "yesterday" }, { range: "last-month" }, { range: "day", date: "2026-12-03" }, { range: "custom", from: "2026-11-20", to: "2026-12-04" }]) {
    const r = historyRange(params, today);
    const again = historyRange(rangeQuery(r), today);
    assert.deepEqual([again.preset, again.from, again.to], [r.preset, r.from, r.to]);
  }
});

test("roles: duty officers declare cash but are not staff", () => {
  assert.equal(declaresCash("DUTY_OFFICER"), true);
  assert.equal(declaresCash("TL"), true);
  assert.equal(declaresCash("ASSOCIATE"), true);
  assert.equal(declaresCash("ADMIN"), false);
  assert.equal(isStaffRole("DUTY_OFFICER"), false);
});
