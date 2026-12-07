import { test } from "node:test";
import assert from "node:assert/strict";
import { type AllocationData, defaultAllocation, type StaffMember } from "../src/lib/allocation";
import { autoAllocate, checkRules, COUNTERS, slotSizes } from "../src/lib/auto-allocation";

const sections = [
  { id: "gold", slug: "gold", name: "Gold" },
  { id: "kitchen", slug: "kitchen", name: "Kitchen" },
  { id: "lobby", slug: "lobby", name: "Lobby" },
  { id: "lounge", slug: "lounge", name: "Lounge" },
];
const person = (id: string, role: "TL" | "ASSOCIATE" = "ASSOCIATE"): StaffMember => ({ id, code: id, fullName: id, role });
const team = [
  person("Sarvesh", "TL"),
  person("Aron", "TL"),
  person("Lavanya"),
  person("Gunamathi"),
  person("Jithendira"),
  person("Navaneeth"),
  person("Arisudhan"),
];

const repeat = /had .* here yesterday too/;
/** Every rule holds except unavoidable repeats: at most one person repeating Pass in the Noon interval (slots 4 and 6). */
function assertRules(issues: string[], label: string) {
  assert.deepEqual(issues.filter((i) => !repeat.test(i)), [], label);
  const repeats = issues.filter((i) => repeat.test(i));
  assert.ok(repeats.length <= 2, `${label}: ${repeats.join("; ")}`);
  for (const r of repeats) assert.match(r, /^[46]\. .*Interval: .* had Pass/, label);
}

const shared = defaultAllocation(sections);
function run(previous: AllocationData | null, staff: StaffMember[], leave: string[] = [], seed = "s", history = previous ? [previous] : []) {
  return autoAllocate({ current: shared, staff, leave, previous, history, sections, seed });
}
const roles = (d: AllocationData, row: number) => d.grid.rows[row].cells;

test("slot sizes shrink Pass first, then Backup, never B&F", () => {
  assert.deepEqual(slotSizes(5)[2], { bf: 2, pass: 2, backup: 1 });
  assert.deepEqual(slotSizes(5)[3], { bf: null, pass: 3, backup: 2 });
  assert.deepEqual(slotSizes(4)[3], { bf: null, pass: 2, backup: 2 });
  assert.deepEqual(slotSizes(3)[2], { bf: 2, pass: 0, backup: 1 });
  assert.deepEqual(slotSizes(2)[3], { bf: null, pass: 0, backup: 2 });
});

test("first day: split, sizes, TLs never Pass, counters to Lobby associates", () => {
  const r = run(null, team);
  assert.ok(r.ok, JSON.stringify(r));
  const d = r.data;
  assert.equal(d.teams.lounge.length, 2);
  assert.equal(d.teams.lounge.filter((id) => id === "Sarvesh" || id === "Aron").length, 1);
  assert.deepEqual(roles(d, 2), roles(d, 4));
  assert.deepEqual(roles(d, 3), roles(d, 5));
  assert.equal(roles(d, 1).bf, null);
  for (const row of d.grid.rows) assert.ok(!row.cells.pass?.some((id) => id === "Sarvesh" || id === "Aron"));
  const holders = COUNTERS.map((c) => d.duties.find((x) => x.label === c)!.userIds);
  assert.equal(holders[0].length, 1);
  assert.notEqual(holders[0][0], holders[1][0]);
  assert.deepEqual(checkRules(d, null, team, sections), []);
});

test("60 days in a row with leave and a new joiner: every rule holds every day (bar unavoidable repeats)", () => {
  let staff = [...team];
  let previous: AllocationData | null = null;
  const history: AllocationData[] = [];
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let day = 0; day < 60; day++) {
    if (day === 20) staff = [...staff, person("Newbie")];
    // Sometimes one associate is on leave (never a TL: two are required).
    const associates = staff.filter((s) => s.role !== "TL");
    const leave = rand() < 0.3 ? [associates[Math.floor(rand() * associates.length)].id] : [];
    const r = run(previous, staff, leave, `day${day}`, history);
    assert.ok(r.ok, `day ${day}: ${JSON.stringify(r)}`);
    assertRules(checkRules(r.data, previous, staff, sections), `day ${day}`);
    // TLs swap every day.
    if (previous) {
      const tlLounge = r.data.teams.lounge.find((id) => id === "Sarvesh" || id === "Aron");
      assert.ok(!previous.teams.lounge.includes(tlLounge!), `day ${day}: TL did not swap`);
    }
    previous = r.data;
    history.unshift(r.data);
  }
});

test("follows on from the sample sheet (7 Dec)", () => {
  const prev = defaultAllocation(sections);
  prev.teams.lounge = ["Sarvesh", "Lavanya"];
  const g: (string[] | null)[][] = [
    [["Aron"], ["Gunamathi"], ["Jithendira"]],
    [null, ["Gunamathi", "Jithendira"], ["Aron"]],
    [["Aron", "Navaneeth"], ["Gunamathi", "Jithendira"], ["Arisudhan"]],
    [null, ["Gunamathi", "Jithendira", "Arisudhan"], ["Aron", "Navaneeth"]],
    [["Aron", "Navaneeth"], ["Gunamathi", "Jithendira"], ["Arisudhan"]],
    [null, ["Gunamathi", "Jithendira", "Arisudhan"], ["Aron", "Navaneeth"]],
  ].map((x) => x as (string[] | null)[]);
  prev.grid.rows.forEach((row, i) => (row.cells = { bf: g[i][0], pass: g[i][1], backup: g[i][2] }));
  prev.duties[0].userIds = ["Jithendira"];
  prev.duties[1].userIds = ["Gunamathi"];
  const r = run(prev, team);
  assert.ok(r.ok, JSON.stringify(r));
  const d = r.data;
  assert.ok(d.teams.lounge.includes("Aron"), "TLs swap: Aron to the Lounge");
  assert.ok(!d.teams.lounge.includes("Lavanya"), "Lavanya was in the Lounge yesterday");
  assert.notDeepEqual(d.duties[0].userIds, ["Jithendira"]);
  assert.notDeepEqual(d.duties[1].userIds, ["Gunamathi"]);
  assertRules(checkRules(d, prev, team, sections), "sample");
});

test("people on leave are left out; people in Kitchen are kept there", () => {
  const current = defaultAllocation(sections);
  current.teams.kitchen = ["Arisudhan"];
  const r = autoAllocate({ current, staff: team, leave: ["Navaneeth"], previous: null, history: [], sections, seed: "x" });
  assert.ok(r.ok);
  assert.deepEqual(r.data.teams.kitchen, ["Arisudhan"]);
  const all = JSON.stringify({ ...r.data, leave: [] });
  assert.ok(!all.includes("Navaneeth"));
  assert.ok(!JSON.stringify(r.data.grid).includes("Arisudhan"));
  assert.deepEqual(r.data.leave, ["Navaneeth"]);
});

test("explains when the rules cannot be met", () => {
  const oneTL = run(null, team, ["Aron"]);
  assert.equal(oneTL.ok, false);
  assert.match((oneTL as { errors: string[] }).errors[0], /Two TLs/);
  const three = run(null, [...team, person("Third", "TL")]);
  assert.equal(three.ok, false);
});

test("rule check flags manual changes that break rules", () => {
  const r = run(null, team);
  assert.ok(r.ok);
  const d = structuredClone(r.data);
  const lobbyTL = ["Sarvesh", "Aron"].find((id) => !d.teams.lounge.includes(id))!;
  d.grid.rows[0].cells.pass = [lobbyTL];
  const issues = checkRules(d, null, team, sections);
  assert.ok(issues.some((i) => /TL and cannot do Pass/.test(i)), issues.join("\n"));
});

test("same seed gives the same sheet", () => {
  const a = run(null, team, [], "one");
  const b = run(null, team, [], "one");
  assert.deepEqual(a, b);
});
