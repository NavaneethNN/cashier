import { test } from "node:test";
import assert from "node:assert/strict";
import { cashWindow, noCashSectionWindow, nothingToDeclare, notInRoleWindow } from "../src/lib/cash-window";
import {
  businessDayEnd,
  closeRule,
  closesAt,
  formatClock,
  formatDuration,
  parseClock,
  shiftHours,
  shiftLength,
  shiftTimes,
  sortShifts,
  WEEK_OFF,
  type WorkShift,
} from "../src/lib/shifts";

const shift = (over: Partial<WorkShift>): WorkShift => ({
  id: "X",
  name: "X",
  shortName: "X",
  startMinute: 540,
  endMinute: 1080,
  worksAs: "MORNING",
  color: "sky",
  isActive: true,
  cashCloseMinutes: 120,
  stockCloseMinutes: null,
  ...over,
});
const morning = shift({ id: "MORNING", name: "Morning" });
const evening = shift({ id: "EVENING", name: "Evening", startMinute: 1020, endMinute: 180, worksAs: "EVENING" });
/** An IST wall-clock time as an instant. */
const ist = (s: string) => new Date(`${s}+05:30`);

test("clock and duration text", () => {
  assert.equal(formatClock(540), "9 AM");
  assert.equal(formatClock(570), "9:30 AM");
  assert.equal(formatClock(0), "12 AM");
  assert.equal(formatClock(720), "12 PM");
  assert.equal(formatClock(1260), "9 PM");
  assert.equal(shiftHours(evening), "5 PM – 3 AM");
  assert.equal(formatDuration(120), "2 h");
  assert.equal(formatDuration(90), "1 h 30 min");
  assert.equal(formatDuration(30), "30 min");
  assert.equal(closeRule(null, "no limit"), "no limit");
  assert.equal(closeRule(0, ""), "when the shift ends");
  assert.equal(closeRule(120, ""), "2 h after the shift ends");
});

test("parseClock accepts HH:MM only", () => {
  assert.equal(parseClock("09:00"), 540);
  assert.equal(parseClock("23:59"), 1439);
  assert.equal(parseClock("24:00"), null);
  assert.equal(parseClock("9:00"), null);
  assert.equal(parseClock(""), null);
  assert.equal(parseClock(540), null);
});

test("shift length crosses midnight", () => {
  assert.equal(shiftLength(morning), 540);
  assert.equal(shiftLength(evening), 600);
});

test("shift times are IST and a late end is the next calendar day", () => {
  const m = shiftTimes(morning, "2026-12-11");
  assert.equal(m.start.toISOString(), ist("2026-12-11T09:00:00").toISOString());
  assert.equal(m.end.toISOString(), ist("2026-12-11T18:00:00").toISOString());
  const e = shiftTimes(evening, "2026-12-11");
  assert.equal(e.start.toISOString(), ist("2026-12-11T17:00:00").toISOString());
  assert.equal(e.end.toISOString(), ist("2026-12-12T03:00:00").toISOString());
  // A shift starting after midnight, before the 6 AM cut-over, belongs to the night after the date.
  const night = shiftTimes(shift({ startMinute: 60, endMinute: 360 }), "2026-12-11");
  assert.equal(night.start.toISOString(), ist("2026-12-12T01:00:00").toISOString());
});

test("closing times: cash defaults to the end of the business day, stock to no limit", () => {
  assert.equal(closesAt(morning, "2026-12-11", "cash")!.toISOString(), ist("2026-12-11T20:00:00").toISOString());
  assert.equal(closesAt(evening, "2026-12-11", "cash")!.toISOString(), ist("2026-12-12T05:00:00").toISOString());
  assert.equal(closesAt(morning, "2026-12-11", "stock"), null);
  assert.equal(closesAt(shift({ stockCloseMinutes: 0 }), "2026-12-11", "stock")!.toISOString(), ist("2026-12-11T18:00:00").toISOString());
  assert.equal(
    closesAt(shift({ cashCloseMinutes: null }), "2026-12-11", "cash")!.toISOString(),
    businessDayEnd("2026-12-11").toISOString(),
  );
  assert.equal(businessDayEnd("2026-12-11").toISOString(), ist("2026-12-12T06:00:00").toISOString());
});

test("shifts sort by start from the cut-over", () => {
  const list = sortShifts([evening, shift({ name: "Night", startMinute: 60, endMinute: 360 }), morning]);
  assert.deepEqual(
    list.map((s) => s.name),
    ["Morning", "Evening", "Night"],
  );
});

test("cash window: not yet, open, closed", () => {
  const d = "2026-12-11";
  assert.equal(cashWindow(d, morning, null, ist("2026-12-11T08:00:00")).state, "NOT_YET");
  assert.equal(cashWindow(d, morning, null, ist("2026-12-11T12:00:00")).state, "OPEN");
  assert.equal(cashWindow(d, morning, null, ist("2026-12-11T19:59:00")).state, "OPEN");
  assert.equal(cashWindow(d, morning, null, ist("2026-12-11T20:00:00")).state, "CLOSED");
  // An evening shift's window runs past midnight, until 2 h after the shift ends.
  assert.equal(cashWindow(d, evening, null, ist("2026-12-12T04:30:00")).state, "OPEN");
  assert.equal(cashWindow(d, evening, null, ist("2026-12-12T05:00:00")).state, "CLOSED");
});

test("cash window: no shift is open all business day; week off never", () => {
  const d = "2026-12-11";
  assert.equal(cashWindow(d, null, null, ist("2026-12-11T07:00:00")).state, "OPEN");
  assert.equal(cashWindow(d, null, null, ist("2026-12-12T05:59:00")).state, "OPEN");
  assert.equal(cashWindow(d, null, null, ist("2026-12-12T06:00:00")).state, "CLOSED");
  assert.equal(cashWindow(d, WEEK_OFF, null, ist("2026-12-11T12:00:00")).state, "WEEK_OFF");
});

test("cash window: a reopening opens it until then", () => {
  const d = "2026-12-11";
  const now = ist("2026-12-11T21:00:00");
  const w = cashWindow(d, morning, ist("2026-12-11T22:00:00"), now);
  assert.equal(w.state, "OPEN");
  assert.equal(w.closesAt.toISOString(), ist("2026-12-11T22:00:00").toISOString());
  assert.ok(w.reopenedUntil);
  // An expired reopening counts for nothing.
  const expired = cashWindow(d, morning, ist("2026-12-11T20:30:00"), now);
  assert.equal(expired.state, "CLOSED");
  assert.equal(expired.reopenedUntil, null);
});

test("cash window: a section with no cash asks only those Vista shows billing, until the business day ends", () => {
  const d = "2026-12-11";
  const at = ist("2026-12-11T12:00:00");
  const open = cashWindow(d, morning, null, at);
  assert.equal(noCashSectionWindow(open, false, at).state, "NO_CASH_SECTION");
  assert.equal(nothingToDeclare("NO_CASH_SECTION"), true);
  assert.equal(noCashSectionWindow(open, true, at).state, "OPEN");
  // The report came in after their shift's own closing time.
  const late = ist("2026-12-12T01:00:00");
  const closed = cashWindow(d, morning, null, late);
  assert.equal(closed.state, "CLOSED");
  const asked = noCashSectionWindow(closed, true, late);
  assert.equal(asked.state, "OPEN");
  assert.equal(asked.closesAt.toISOString(), businessDayEnd(d).toISOString());
  const over = new Date(businessDayEnd(d).getTime() + 1000);
  assert.equal(noCashSectionWindow(cashWindow(d, morning, null, over), true, over).state, "CLOSED");
  // Reopened by the admin, or on week off: as for anyone else.
  assert.equal(noCashSectionWindow(cashWindow(d, morning, ist("2026-12-11T22:00:00"), ist("2026-12-11T21:00:00")), false).state, "OPEN");
  assert.equal(noCashSectionWindow(cashWindow(d, WEEK_OFF, null, at), true, at).state, "WEEK_OFF");
});

test("a role that doesn't declare cash is asked only for a day Vista shows them billing", () => {
  const d = "2026-12-11";
  const at = new Date("2026-12-11T12:00:00+05:30");
  const open = cashWindow(d, null, null, at);
  assert.equal(notInRoleWindow(open, false, at).state, "NOT_IN_ROLE");
  assert.equal(nothingToDeclare("NOT_IN_ROLE"), true);
  assert.equal(notInRoleWindow(open, true, at).state, "OPEN");
  const reopened = cashWindow(d, null, new Date("2026-12-11T14:00:00+05:30"), at);
  assert.equal(notInRoleWindow(reopened, false, at).state, "OPEN", "the admin reopened it for them");
});
