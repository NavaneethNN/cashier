import { test } from "node:test";
import assert from "node:assert/strict";
import { noEveningCloserText, sectionsWithoutEveningCloser } from "../src/lib/evening-roster";

const gold = { id: "g", name: "Ground Floor" };
const lobby = { id: "l", name: "Lobby" };
const lounge = { id: "o", name: "Lounge" };
const kitchen = { id: "k", name: "Kitchen" };
const all = [gold, lobby, lounge, kitchen];

const shifts: Record<string, string> = { lavanya: "MORNING", jothi: "MORNING", raj: "MORNING", surya: "MID", prathi: "EVENING", vasu: "EVENING" };
const worksAs = (id: string) => shifts[id];

test("29 Dec 2026: a Morning-only roster leaves every section without an Evening closer", () => {
  const people = new Map([
    ["g", ["lavanya", "surya"]],
    ["l", ["jothi"]],
    ["o", [] as string[]],
    ["k", ["raj"]],
  ]);
  assert.deepEqual(
    sectionsWithoutEveningCloser(all, people, worksAs).map((s) => s.name),
    ["Ground Floor", "Lobby", "Lounge", "Kitchen"],
  );
});

test("an Evening shift on the team covers its section; Morning and Mid shifts don't", () => {
  const people = new Map([
    ["g", ["lavanya", "prathi"]],
    ["l", ["jothi", "vasu"]],
    ["o", ["surya"]],
    ["k", ["raj"]],
  ]);
  assert.deepEqual(
    sectionsWithoutEveningCloser(all, people, worksAs).map((s) => s.name),
    ["Lounge", "Kitchen"],
  );
});

test("someone on a team with no shift set may do the Evening closing", () => {
  const people = new Map([["k", ["newcomer"]]]);
  assert.deepEqual(sectionsWithoutEveningCloser([kitchen], people, worksAs), []);
});

test("no warning once a section's Evening closing is in", () => {
  assert.deepEqual(sectionsWithoutEveningCloser([lounge], new Map(), worksAs, new Set(["o"])), []);
});

test("the dashboard line names the sections", () => {
  assert.equal(noEveningCloserText([lobby]), "Nobody on today's roster can do the Evening closing for Lobby.");
  assert.equal(noEveningCloserText([gold, lobby, kitchen]), "Nobody on today's roster can do the Evening closing for Ground Floor, Lobby and Kitchen.");
});
