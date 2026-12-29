import { test } from "node:test";
import assert from "node:assert/strict";
import { eveningGate, eveningLockedMessage, eveningWaitingText, isMorningDone, readEveningOverrides, withEveningOverride } from "../src/lib/evening-gate";

const gold = { id: "g", name: "Gold", slug: "gold" };
const lobby = { id: "l", name: "Lobby", slug: "lobby" };
const lounge = { id: "o", name: "Lounge", slug: "lounge" };
const kitchen = { id: "k", name: "Kitchen", slug: "kitchen" };
const all = [gold, lobby, lounge, kitchen];

test("a Morning closing counts as done once submitted, never before", () => {
  assert.equal(isMorningDone("COMPLETED"), true);
  assert.equal(isMorningDone("OPENING_COMPLETED"), false);
  assert.equal(isMorningDone("PENDING"), false);
  assert.equal(isMorningDone(undefined), false);
  assert.equal(isMorningDone(null), false);
});

test("Evening stays locked until every section's Morning closing is in", () => {
  const status = new Map([
    ["g", "COMPLETED"],
    ["l", "COMPLETED"],
    ["k", "OPENING_COMPLETED"],
  ]);
  const gate = eveningGate(all, status, null);
  assert.equal(gate.open, false);
  assert.deepEqual(
    gate.pending.map((s) => s.name),
    ["Lounge", "Kitchen"],
  );
});

test("Evening opens once the last Morning closing is submitted", () => {
  const status = new Map(all.map((s) => [s.id, "COMPLETED"]));
  const gate = eveningGate(all, status, null);
  assert.equal(gate.open, true);
  assert.deepEqual(gate.pending, []);
});

test("an early opening opens Evening for the day and keeps the pending list for the record", () => {
  const override = { byName: "Duty Officer", at: "2026-12-25T12:00:00.000Z" };
  const gate = eveningGate(all, new Map([["g", "COMPLETED"]]), override);
  assert.equal(gate.open, true);
  assert.equal(gate.override, override);
  assert.deepEqual(
    gate.pending.map((s) => s.slug),
    ["lobby", "lounge", "kitchen"],
  );
});

test("a status of a section that is not required changes nothing (e.g. an inactive section)", () => {
  const gate = eveningGate(
    [gold, lobby],
    new Map([
      ["g", "COMPLETED"],
      ["l", "COMPLETED"],
    ]),
    null,
  );
  assert.equal(gate.open, true);
});

test("no required sections: Evening is open (nothing to wait for)", () => {
  assert.equal(eveningGate([], new Map(), null).open, true);
});

test("staff messages name the pending sections", () => {
  assert.equal(
    eveningLockedMessage([lounge, kitchen]),
    "The evening closing opens once every section's morning closing is submitted. Still waiting for Lounge and Kitchen.",
  );
  assert.match(eveningLockedMessage([gold, lounge, kitchen]), /Gold, Lounge and Kitchen\.$/);
  assert.match(eveningLockedMessage([kitchen]), /Still waiting for Kitchen\.$/);
  assert.equal(eveningWaitingText([lounge]), "Waiting for Lounge morning closing");
});

test("stored early openings: only well-formed entries are read", () => {
  const read = readEveningOverrides({
    "2026-12-25": { byName: "A", at: "2026-12-25T10:00:00Z" },
    "25-12-2026": { byName: "B", at: "x" },
    "2026-12-24": { byName: 3, at: "x" },
    "2026-12-23": null,
  });
  assert.deepEqual(read, { "2026-12-25": { byName: "A", at: "2026-12-25T10:00:00Z" } });
  assert.deepEqual(readEveningOverrides(null), {});
  assert.deepEqual(readEveningOverrides([1, 2]), {});
  assert.deepEqual(readEveningOverrides("x"), {});
});

test("writing an early opening keeps the last month and can take one back", () => {
  const current = {
    "2026-11-20": { byName: "Old", at: "2026-11-20T10:00:00Z" },
    "2026-12-01": { byName: "Kept", at: "2026-12-01T10:00:00Z" },
  };
  const entry = { byName: "Now", at: "2026-12-25T10:00:00Z" };
  const next = withEveningOverride(current, "2026-12-25", entry);
  assert.deepEqual(Object.keys(next).sort(), ["2026-12-01", "2026-12-25"]);
  assert.equal(next["2026-12-25"], entry);
  const undone = withEveningOverride(next, "2026-12-25", null);
  assert.deepEqual(Object.keys(undone), ["2026-12-01"]);
});

test("once the Evening closing has started it stays open, even if a section becomes required later", () => {
  const status = new Map([
    ["g", "COMPLETED"],
    ["l", "COMPLETED"],
  ]);
  // Lounge and Kitchen were given products after the evening began.
  const gate = eveningGate(all, status, null, true);
  assert.equal(gate.open, true);
  assert.equal(gate.started, true);
  assert.deepEqual(
    gate.pending.map((s) => s.name),
    ["Lounge", "Kitchen"],
  );
  assert.equal(eveningGate(all, status, null, false).open, false);
});
