import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addToZone,
  countableSectionIds,
  countersBySection,
  defaultAllocation,
  dutiesOf,
  fixedSections,
  removeFromZone,
  sanitizeAllocation,
  sheetSectionIds,
  sheetSideSections,
  zonesOf,
  type ZoneId,
} from "../src/lib/allocation";

const sections = [
  { id: "lobby", slug: "lobby", name: "Lobby" },
  { id: "lounge", slug: "lounge", name: "Lounge" },
];

test("default Lobby layout: five shows, counters", () => {
  const d = defaultAllocation(sections);
  assert.equal(d.grid.sectionId, "lobby");
  assert.deepEqual(
    d.grid.roles.map((r) => r.label),
    ["Beginning & Finishing", "Pass", "Backup"],
  );
  assert.equal(d.grid.rows.length, 11);
  // Interval rows have no "Beginning & Finishing" slot ("—").
  assert.equal(d.grid.rows[1].cells.bf, null);
  assert.deepEqual(
    d.duties.map((x) => x.label),
    ["BMS & Viben", "Swiggy / Zomato"],
  );
  assert.deepEqual(d.posts, []); // the Gold layout (Box Office, no counters) is tested in auto-allocation.test.ts
});

test("zones: add, toggle, remove; unused cells stay unused", () => {
  let d = defaultAllocation(sections);
  const cell: ZoneId = `cell:${d.grid.rows[0].id}:pass`;
  const unused: ZoneId = `cell:${d.grid.rows[1].id}:bf`;
  d = addToZone(d, "team:lounge", "u1");
  d = addToZone(d, cell, "u1");
  d = addToZone(d, cell, "u1"); // no duplicates
  assert.deepEqual(zonesOf(d, "u1"), ["team:lounge", cell]);
  assert.equal(addToZone(d, unused, "u1"), d);
  d = addToZone(d, cell, "u1", true); // toggle off
  d = removeFromZone(d, "team:lounge", "u1");
  assert.deepEqual(zonesOf(d, "u1"), []);
});

test("counters: section team plus everyone in the grid's section", () => {
  let d = defaultAllocation(sections);
  d = addToZone(d, "team:lounge", "a");
  d = addToZone(d, `cell:${d.grid.rows[2].id}:backup`, "b");
  d = addToZone(d, "team:lobby", "c");
  d = addToZone(d, `duty:${d.duties[0].id}`, "e"); // duty only: no counting
  const c = countersBySection(d);
  assert.deepEqual([...c.get("lounge")!], ["a"]);
  assert.deepEqual([...c.get("lobby")!].sort(), ["b", "c"]);
  assert.equal(
    [...c.values()].some((s) => s.has("e")),
    false,
  );
  assert.deepEqual(dutiesOf(d, "b"), ["3. Noon Show – Beginning & Finishing — Backup"]);
  assert.deepEqual(dutiesOf(d, "e"), ["BMS & Viben"]);
});

test("sanitize drops unknown people/sections and trims labels", () => {
  const raw = {
    teams: { lounge: ["a", "ghost", "a"], nowhere: ["a"] },
    grid: {
      sectionId: "evil",
      roles: [{ id: "r", label: "  Pass   duty " }],
      rows: [{ id: "x", label: "", cells: { r: ["a", 5, "ghost"], extra: ["a"] } }],
    },
    duties: [{ id: "d", label: "x".repeat(200), userIds: ["a"] }, { label: "no id" }],
  };
  const d = sanitizeAllocation(raw, new Set(["a"]), new Set(["lobby", "lounge"]));
  assert.deepEqual(d.teams, { lobby: [], lounge: ["a"] });
  assert.equal(d.grid.sectionId, null);
  assert.equal(d.grid.roles[0].label, "Pass duty");
  assert.deepEqual(d.grid.rows[0], { id: "x", label: "Slot", cells: { r: ["a"] } });
  assert.equal(d.duties.length, 1);
  assert.equal(d.duties[0].label.length, 60);
});

const four = [
  { id: "gold", slug: "gold", name: "Gold" },
  { id: "lobby", slug: "lobby", name: "Lobby" },
  { id: "kitchen", slug: "kitchen", name: "Kitchen" },
  { id: "lounge", slug: "lounge", name: "Lounge" },
];

test("the Kitchen is staffed by the admin for every day, not on the daily sheets", () => {
  assert.deepEqual(
    fixedSections(four).map((s) => s.id),
    ["kitchen"],
  );
  assert.deepEqual(
    sheetSideSections("lobby", four).map((s) => s.id),
    ["lounge"],
  );
  assert.deepEqual(sheetSideSections("gold", four), []);
  assert.deepEqual(sheetSectionIds("lobby", "lobby", four), ["lobby", "lounge"]);
  assert.deepEqual(sheetSectionIds("gold", "gold", four), ["gold"]);
  // A sheet saved with a Kitchen list keeps only its own sections.
  const data = sanitizeAllocation({ teams: { lounge: ["a"], kitchen: ["b"] } }, new Set(["a", "b"]), new Set(sheetSectionIds("lobby", "lobby", four)));
  assert.deepEqual(data.teams, { lobby: [], lounge: ["a"] });
});

test("who may count: the Kitchen from the admin's list (not on a week off), the rest from the day's sheets", () => {
  const rows = (onSheet: string[], fixedMember: string[]) =>
    four.map((s) => ({ ...s, onSheet: onSheet.includes(s.id), fixedMember: fixedMember.includes(s.id) }));
  const ids = (set: Set<string>) => [...set].sort();
  // In the admin's Kitchen list: the Kitchen every day, plus what the sheets give.
  assert.deepEqual(ids(countableSectionIds(rows(["lobby"], ["kitchen"]), false)), ["kitchen", "lobby"]);
  // Week off: not the Kitchen.
  assert.deepEqual(ids(countableSectionIds(rows([], ["kitchen"]), true)), []);
  // A Kitchen place left on an older sheet no longer counts.
  assert.deepEqual(ids(countableSectionIds(rows(["kitchen", "lounge"], []), false)), ["lounge"]);
});
