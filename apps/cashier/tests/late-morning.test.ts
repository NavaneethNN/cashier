import { test } from "node:test";
import assert from "node:assert/strict";
import { eveningGate, lateMorningClosings, lateMorningText } from "../src/lib/evening-gate";

const gold = { id: "g", name: "Ground Floor", slug: "gold" };
const lounge = { id: "o", name: "Lounge", slug: "lounge" };
const kitchen = { id: "k", name: "Kitchen", slug: "kitchen" };
const due = new Date("2026-12-30T12:30:00Z"); // 6 PM IST

test("30 Dec 2026: Lounge's morning closing still missing after 6 PM is late", () => {
  const gate = eveningGate([gold, lounge], new Map([["g", "COMPLETED"]]), null);
  assert.deepEqual(lateMorningClosings(gate, due, new Date("2026-12-30T20:00:00Z")), [lounge]);
});

test("not late before the Morning shift ends, once it is in, or once opened early", () => {
  const waiting = eveningGate([gold, lounge], new Map([["g", "COMPLETED"]]), null);
  assert.deepEqual(lateMorningClosings(waiting, due, new Date("2026-12-30T11:00:00Z")), []);
  const allIn = eveningGate(
    [gold, lounge],
    new Map([
      ["g", "COMPLETED"],
      ["o", "COMPLETED"],
    ]),
    null,
  );
  assert.deepEqual(lateMorningClosings(allIn, due, new Date("2026-12-30T20:00:00Z")), []);
  const early = eveningGate([gold, lounge], new Map(), { byName: "Admin", at: "2026-12-30T19:00:00Z" });
  assert.deepEqual(lateMorningClosings(early, due, new Date("2026-12-30T20:00:00Z")), []);
  assert.deepEqual(lateMorningClosings(waiting, null, new Date("2026-12-30T20:00:00Z")), []);
});

test("the dashboard line names the late sections", () => {
  assert.equal(lateMorningText([lounge]), "Lounge's morning closing isn't in yet, so the evening closing is still locked for every section.");
  assert.equal(
    lateMorningText([lounge, kitchen]),
    "The morning closings of Lounge and Kitchen aren't in yet, so the evening closing is still locked for every section.",
  );
});
