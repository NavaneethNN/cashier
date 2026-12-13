import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canCountOnRoster,
  displayName,
  nextSections,
  rosterOnly,
  rosterSections,
  sharedNames,
  whoWhere,
  type RosterPerson,
} from "../src/lib/roster";
import { WEEK_OFF } from "../src/lib/shifts";

test("the roster alone gives counting access from 14 Dec 2026", () => {
  assert.equal(rosterOnly("2026-12-13"), false);
  assert.equal(rosterOnly("2026-12-14"), true);
  assert.equal(rosterOnly("2027-01-01"), true);
  assert.equal(canCountOnRoster(true, false), true);
  assert.equal(canCountOnRoster(true, true), false);
  assert.equal(canCountOnRoster(false, false), false);
});

test("roster sections: active only, Lobby, Lounge, Gold, Kitchen, then others", () => {
  const out = rosterSections([
    { slug: "kitchen", name: "Kitchen" },
    { slug: "bar", name: "Bar" },
    { slug: "gold", name: "Gold" },
    { slug: "old", name: "Old", isActive: false },
    { slug: "lounge", name: "Lounge" },
    { slug: "lobby", name: "Lobby" },
  ]);
  assert.deepEqual(out.map((s) => s.slug), ["lobby", "lounge", "gold", "kitchen", "bar"]);
});

test("a tap switches an associate's section and toggles a TL's", () => {
  assert.deepEqual(nextSections("ASSOCIATE", [], "gold"), ["gold"]);
  assert.deepEqual(nextSections("ASSOCIATE", ["lobby"], "gold"), ["gold"]);
  assert.deepEqual(nextSections("ASSOCIATE", ["gold"], "gold"), []);
  assert.deepEqual(nextSections("TL", ["lobby"], "gold"), ["lobby", "gold"]);
  assert.deepEqual(nextSections("TL", ["lobby", "gold"], "lobby"), ["gold"]);
});

const person = (id: string, fullName: string, role: "TL" | "ASSOCIATE" = "ASSOCIATE"): RosterPerson => ({
  id,
  fullName,
  code: id,
  role,
});

test("who's where puts each person in their section and shift", () => {
  const people = [
    person("1005", "John"),
    person("1010", "John"),
    person("1001", "Asha", "TL"),
    person("1002", "Balaji"),
    person("1003", "Chitra"),
    person("1004", "Dev"),
    person("1006", "Esha"),
  ];
  const shifts = [
    { id: "M", name: "Morning", shortName: "M" },
    { id: "E", name: "Evening", shortName: "E" },
  ];
  const out = whoWhere(
    people,
    ["lobby", "lounge", "gold"],
    shifts,
    { "1005": ["gold"], "1010": ["lobby"], "1001": ["lobby", "gold"], "1002": ["lounge"], "1004": ["gold"] },
    { "1005": "E", "1010": "M", "1001": "M", "1002": "E", "1003": "M", "1004": WEEK_OFF },
  );
  const row = (id: string) => out.rows.find((r) => r.sectionId === id)!;
  assert.deepEqual(row("lobby").byShift.M.map((p) => p.id), ["1001", "1010"]);
  assert.deepEqual(row("gold").byShift.M.map((p) => p.id), ["1001"]);
  assert.deepEqual(row("gold").byShift.E.map((p) => p.id), ["1005"]);
  assert.deepEqual(row("lounge").byShift.E.map((p) => p.id), ["1002"]);
  assert.equal(row("gold").total, 2);
  assert.deepEqual(out.noSection.map((p) => p.id), ["1003"]);
  assert.deepEqual(out.weekOff.map((p) => p.id), ["1004"]);
  assert.deepEqual(out.notSet.map((p) => p.id), ["1006"]);
  assert.deepEqual(out.shiftTotals, { M: 3, E: 2 });
});

test("a section without a shift yet is listed apart", () => {
  const out = whoWhere([person("1", "A")], ["kitchen"], [{ id: "M", name: "Morning", shortName: "M" }], { "1": ["kitchen"] }, {});
  assert.deepEqual(out.rows[0].noShift.map((p) => p.id), ["1"]);
  assert.equal(out.rows[0].total, 1);
});

test("names two people share show their Staff ID", () => {
  const shared = sharedNames([{ fullName: "John" }, { fullName: "john " }, { fullName: "Asha" }]);
  assert.equal(displayName({ fullName: "John", code: "1005" }, shared), "John (1005)");
  assert.equal(displayName({ fullName: "Asha", code: "1001" }, shared), "Asha");
});
