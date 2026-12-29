import { test } from "node:test";
import assert from "node:assert/strict";
import {
  batchOf,
  type BatchRun,
  closedCount,
  currentWindow,
  groupBySection,
  isRunning,
  nextBoundary,
  nextDayStart,
  plannedEnd,
  runEnd,
  runningRun,
  windowAt,
  windowByNo,
} from "../src/batches";

// 8:00 pm in India.
const at = (hhmm: string, day = "2026-12-29") => new Date(`${day}T${hhmm}:00+05:30`);
const interval = (more: Partial<BatchRun> = {}): BatchRun => ({
  id: "r1",
  sectionId: "lobby",
  mode: "interval",
  minutes: 20,
  startedAt: at("20:00"),
  endsAt: at("20:20"),
  stoppedAt: null,
  ...more,
});
const timer = (more: Partial<BatchRun> = {}): BatchRun => ({
  id: "t1",
  sectionId: "lobby",
  mode: "timer",
  minutes: 5,
  startedAt: at("20:00"),
  endsAt: at("06:00", "2026-12-30"),
  stoppedAt: null,
  ...more,
});

test("Interval Mode is one group from the start until 20 minutes later", () => {
  const r = interval();
  const w = windowAt(r, at("20:05"), at("20:06"))!;
  assert.deepEqual([w.no, w.from, w.to, w.closed], [0, at("20:00"), at("20:20"), false]);
  assert.equal(windowAt(r, at("19:59"), at("20:06")), null);
  // At the moment it ends, an order follows the normal flow.
  assert.equal(windowAt(r, at("20:20"), at("20:21")), null);
  assert.equal(windowByNo(r, 1, at("20:21")), null);
});

test("Interval Mode turns itself off after 20 minutes with nobody doing anything", () => {
  const r = interval();
  assert.equal(isRunning(r, new Date(at("20:20").getTime() - 1)), true);
  assert.equal(isRunning(r, at("20:20")), false);
  assert.equal(windowByNo(r, 0, at("20:20"))!.closed, true);
  assert.equal(runningRun([r], "lobby", at("20:25")), null);
  assert.equal(plannedEnd("interval", at("20:00"), at("06:00", "2026-12-30")).getTime(), at("20:20").getTime());
});

test("turning it off early closes the group then", () => {
  const r = interval({ stoppedAt: at("20:10") });
  assert.equal(runEnd(r).getTime(), at("20:10").getTime());
  assert.equal(isRunning(r, at("20:10")), false);
  assert.equal(windowAt(r, at("20:09"), at("20:10"))!.to.getTime(), at("20:10").getTime());
  assert.equal(windowAt(r, at("20:12"), at("20:12")), null);
  // Turned off after it had ended by itself: its end stays.
  assert.equal(runEnd(interval({ stoppedAt: at("20:30") })).getTime(), at("20:20").getTime());
});

test("timer mode makes a group every few minutes", () => {
  const r = timer();
  const w = windowAt(r, at("20:07"), at("20:08"))!;
  assert.deepEqual([w.no, w.from, w.to, w.closed], [1, at("20:05"), at("20:10"), false]);
  // An order arriving as a group closes goes to the next one.
  assert.equal(windowAt(r, at("20:10"), at("20:10"))!.no, 2);
  assert.equal(windowByNo(r, 1, at("20:10"))!.closed, true);
  assert.equal(currentWindow(r, at("20:11"))!.no, 2);
  assert.equal(nextBoundary([r], at("20:11"))!.getTime(), at("20:15").getTime());
});

test("timer mode turned off mid-group ends that group then; it stops by itself at 6 AM", () => {
  const r = timer({ stoppedAt: at("20:12") });
  const last = windowByNo(r, 2, at("20:12"))!;
  assert.deepEqual([last.from, last.to, last.closed], [at("20:10"), at("20:12"), true]);
  assert.equal(windowByNo(r, 3, at("20:30")), null);
  assert.equal(windowAt(r, at("20:12"), at("20:13")), null);
  assert.equal(isRunning(timer(), at("05:59", "2026-12-30")), true);
  assert.equal(isRunning(timer(), at("06:00", "2026-12-30")), false);
});

test("the next start of the business day is the next 6 AM in India", () => {
  assert.equal(nextDayStart(at("20:00"), 6).getTime(), at("06:00", "2026-12-30").getTime());
  assert.equal(nextDayStart(at("04:30", "2026-12-30"), 6).getTime(), at("06:00", "2026-12-30").getTime());
  assert.equal(nextDayStart(at("06:00", "2026-12-30"), 6).getTime(), at("06:00", "2026-12-31").getTime());
});

test("closed groups are counted, so screens notice a group closing", () => {
  assert.equal(closedCount([interval()], at("20:19")), 0);
  assert.equal(closedCount([interval()], at("20:20")), 1);
  assert.equal(closedCount([timer()], at("20:11")), 2);
  assert.equal(closedCount([timer({ stoppedAt: at("20:12") })], at("20:30")), 3);
  assert.equal(closedCount([timer({ stoppedAt: at("20:10") })], at("20:30")), 2);
  assert.equal(closedCount([interval()], at("19:00")), 0);
});

test("only the section's own run groups its orders", () => {
  const runs = [interval(), interval({ id: "r2", sectionId: "gold" })];
  assert.equal(batchOf(runs, "lobby", at("20:05"), at("20:06"))!.runId, "r1");
  assert.equal(batchOf(runs, "gold", at("20:05"), at("20:06"))!.runId, "r2");
  assert.equal(batchOf(runs, "ground", at("20:05"), at("20:06")), null);
});

test("cards are split into groups in the order they arrived, and the rest", () => {
  type C = { id: string; at: Date; isNew: boolean };
  const c = (id: string, hhmm: string, isNew = true): C => ({ id, at: at(hhmm), isNew });
  const cards = [c("late", "20:08"), c("early", "20:01"), c("before", "19:50"), c("next", "20:12"), c("after", "20:30")];
  const { batches, rest } = groupBySection(
    cards,
    [timer({ stoppedAt: at("20:15") })],
    "lobby",
    at("20:13"),
    (x) => x.at,
    (x) => x.isNew,
  );
  assert.deepEqual(
    rest.map((x) => x.id),
    ["before", "after"],
  );
  assert.deepEqual(
    batches.map((b) => [b.window.no, b.state, b.cards.map((x) => x.id)]),
    [
      [0, "ready", ["early"]],
      [1, "ready", ["late"]],
      [2, "collecting", ["next"]],
    ],
  );
  const one = groupBySection(
    [c("b", "20:09"), c("a", "20:02"), c("c", "20:15")],
    [interval()],
    "lobby",
    at("20:21"),
    (x) => x.at,
    (x) => x.isNew,
  );
  assert.deepEqual(
    one.batches[0]!.cards.map((x) => x.id),
    ["a", "b", "c"],
  );
  const accepted = groupBySection(
    [c("a", "20:01", false)],
    [interval()],
    "lobby",
    at("20:30"),
    (x) => x.at,
    (x) => x.isNew,
  );
  assert.equal(accepted.batches[0]!.state, "accepted");
});
