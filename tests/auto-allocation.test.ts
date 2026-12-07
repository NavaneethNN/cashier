import { test } from "node:test";
import assert from "node:assert/strict";
import { type AllocationData, defaultAllocation, type StaffMember } from "../src/lib/allocation";
import { type Areas, autoAllocate, checkRules, COUNTERS, slotSizes, suggestAreas } from "../src/lib/auto-allocation";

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
const TLS = new Set(["Sarvesh", "Aron"]);
const ids = (staff: StaffMember[]) => staff.map((s) => s.id);
const shared = defaultAllocation(sections);

type Day = { staff?: StaffMember[]; available?: string[]; leave?: string[]; areas?: Areas; previous?: AllocationData | null; history?: AllocationData[]; current?: AllocationData; date?: string };
function base(day: Day) {
  const staff = day.staff ?? team;
  const leave = day.leave ?? [];
  return {
    staff,
    available: day.available ?? ids(staff).filter((id) => !leave.includes(id)),
    leave,
    previous: day.previous ?? null,
    history: day.history ?? (day.previous ? [day.previous] : []),
    sections,
    seed: day.date ?? "2026-12-08",
  };
}
function run(day: Day) {
  const input = base(day);
  const areas = day.areas ?? suggestAreas(input);
  return autoAllocate({ ...input, current: day.current ?? shared, areas });
}

const repeat = /had .* here yesterday too/;
/** Every rule holds except unavoidable repeats: at most one person repeating Pass in the Noon interval (slots 4 and 6). */
function assertRules(issues: string[], label: string) {
  assert.deepEqual(issues.filter((i) => !repeat.test(i)), [], label);
  const repeats = issues.filter((i) => repeat.test(i));
  assert.ok(repeats.length <= 2, `${label}: ${repeats.join("; ")}`);
  for (const r of repeats) assert.match(r, /^[46]\. .*Interval: .* had Pass/, label);
}
const roles = (d: AllocationData, row: number) => d.grid.rows[row].cells;

test("slot sizes shrink Pass first, then Backup, never B&F", () => {
  assert.deepEqual(slotSizes(5)[2], { bf: 2, pass: 2, backup: 1 });
  assert.deepEqual(slotSizes(5)[3], { bf: null, pass: 3, backup: 2 });
  assert.deepEqual(slotSizes(4)[3], { bf: null, pass: 2, backup: 2 });
  assert.deepEqual(slotSizes(3)[2], { bf: 2, pass: 0, backup: 1 });
  assert.deepEqual(slotSizes(2)[3], { bf: null, pass: 0, backup: 2 });
});

test("nothing is allocated until the TL has marked everyone's availability", () => {
  const input = base({});
  const r = autoAllocate({ ...input, available: ids(team).slice(1), leave: [], current: shared, areas: suggestAreas(input) });
  assert.equal(r.ok, false);
  assert.match((r as { errors: string[] }).errors[0], /Mark availability first for: Sarvesh/);
});

test("every available member needs an area; areas chosen by the TL are used as given", () => {
  const input = base({ leave: ["Navaneeth"] });
  const missing = autoAllocate({ ...input, current: shared, areas: { lobby: ["Sarvesh", "Gunamathi", "Jithendira"], gold: [], lounge: ["Aron", "Lavanya"] } });
  assert.equal(missing.ok, false);
  assert.match((missing as { errors: string[] }).errors[0], /Choose an area for: Arisudhan/);

  const areas: Areas = { lobby: ["Sarvesh", "Gunamathi", "Jithendira", "Lavanya"], gold: ["Arisudhan"], lounge: ["Aron"] };
  const r = autoAllocate({ ...input, current: shared, areas });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.data.teams.gold, ["Arisudhan"]);
  assert.deepEqual(r.data.teams.lounge, ["Aron"]);
  const inGrid = new Set(r.data.grid.rows.flatMap((row) => Object.values(row.cells).flatMap((c) => c ?? [])));
  for (const id of inGrid) assert.ok(areas.lobby.includes(id), `${id} is not a Lobby member`);
  assert.ok(!JSON.stringify({ ...r.data, leave: [], available: [] }).includes("Navaneeth"), "not-available member placed");
  assert.deepEqual(r.data.leave, ["Navaneeth"]);
});

test("Lobby slots: sizes, slot 5 = 3 and 6 = 4, TLs never Pass, counters to two Lobby associates", () => {
  const r = run({});
  assert.ok(r.ok, JSON.stringify(r));
  const d = r.data;
  assert.deepEqual(roles(d, 2), roles(d, 4));
  assert.deepEqual(roles(d, 3), roles(d, 5));
  assert.equal(roles(d, 1).bf, null);
  for (const row of d.grid.rows) assert.ok(!row.cells.pass?.some((id) => TLS.has(id)));
  const holders = COUNTERS.map((c) => d.duties.find((x) => x.label === c)!.userIds);
  assert.equal(holders[0].length, 1);
  assert.notEqual(holders[0][0], holders[1][0]);
  assert.ok(!TLS.has(holders[0][0]) && !TLS.has(holders[1][0]));
  assert.deepEqual(checkRules(d, null, team, sections), []);
});

test("suggested areas follow the rotation: TLs swap, Lounge changes, Gold stays", () => {
  const prev = run({}) as { ok: true; data: AllocationData };
  const withGold = structuredClone(prev.data);
  // Yesterday someone from the Lobby was in Gold instead.
  const goldie = withGold.teams.lobby[0] ?? "Arisudhan";
  withGold.teams.gold = [goldie];
  const s = suggestAreas(base({ previous: withGold }));
  assert.deepEqual(s.gold, [goldie]);
  const tlLounge = s.lounge.find((id) => TLS.has(id))!;
  assert.ok(!withGold.teams.lounge.includes(tlLounge), "TLs swap");
  for (const id of s.lounge) assert.ok(!withGold.teams.lounge.includes(id), `${id} in the Lounge two days running`);
});

test("60 days in a row (TL accepts suggestions, availability varies): every rule holds (bar unavoidable repeats)", () => {
  let staff = [...team];
  let previous: AllocationData | null = null;
  const history: AllocationData[] = [];
  for (let day = 0; day < 60; day++) {
    if (day === 20) staff = [...staff, person("Newbie")];
    // A fixed rota of days off for associates (TLs present).
    const associates = staff.filter((s) => !TLS.has(s.id));
    const leave = day % 3 === 0 ? [associates[day % associates.length].id] : [];
    const r = run({ staff, leave, previous, history, date: `d${day}` });
    assert.ok(r.ok, `day ${day}: ${JSON.stringify(r)}`);
    assertRules(checkRules(r.data, previous, staff, sections), `day ${day}`);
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
  ];
  prev.grid.rows.forEach((row, i) => (row.cells = { bf: g[i][0], pass: g[i][1], backup: g[i][2] }));
  prev.duties[0].userIds = ["Jithendira"];
  prev.duties[1].userIds = ["Gunamathi"];
  const r = run({ previous: prev });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(r.data.teams.lounge.includes("Aron"), "TLs swap: Aron to the Lounge");
  assert.ok(!r.data.teams.lounge.includes("Lavanya"));
  assert.notDeepEqual(r.data.duties[0].userIds, ["Jithendira"]);
  assert.notDeepEqual(r.data.duties[1].userIds, ["Gunamathi"]);
  assertRules(checkRules(r.data, prev, team, sections), "sample");
});

test("explains what is wrong instead of guessing", () => {
  const input = base({});
  const tooManyTLs = autoAllocate({
    ...input,
    staff: [...team, person("T3", "TL"), person("T4", "TL")],
    available: [...ids(team), "T3", "T4"],
    current: shared,
    areas: { lobby: ["Sarvesh", "Aron", "T3", "T4", "Gunamathi", "Jithendira"], gold: ["Arisudhan", "Navaneeth"], lounge: ["Lavanya"] },
  });
  assert.equal(tooManyTLs.ok, false);
  assert.match((tooManyTLs as { errors: string[] }).errors[0], /Too many TLs in the Lobby/);
  const tiny = autoAllocate({ ...input, current: shared, areas: { lobby: ["Sarvesh"], gold: ["Gunamathi", "Jithendira", "Navaneeth"], lounge: ["Aron", "Lavanya", "Arisudhan"] } });
  assert.equal(tiny.ok, false);
});

test("people in Kitchen stay; someone not available is removed from Kitchen", () => {
  const current = defaultAllocation(sections);
  current.teams.kitchen = ["Arisudhan", "Navaneeth"];
  const input = base({ leave: ["Navaneeth"] });
  const areas: Areas = { lobby: ["Sarvesh", "Gunamathi", "Jithendira", "Lavanya"], gold: [], lounge: ["Aron"], other: { kitchen: ["Arisudhan"] } };
  const r = autoAllocate({ ...input, current, areas });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.data.teams.kitchen, ["Arisudhan"]);
});

test("rule check flags manual changes and unmarked availability", () => {
  const r = run({});
  assert.ok(r.ok);
  const d = structuredClone(r.data);
  const lobbyTL = [...TLS].find((id) => !d.teams.lounge.includes(id))!;
  d.grid.rows[0].cells.pass = [lobbyTL];
  d.available = d.available!.filter((id) => id !== "Lavanya");
  const issues = checkRules(d, null, team, sections);
  assert.ok(issues.some((i) => /TL and cannot do Pass/.test(i)), issues.join("\n"));
  assert.ok(issues.some((i) => /Availability not marked: Lavanya/.test(i)), issues.join("\n"));
});

test("deterministic: the same choices give the same sheet", () => {
  assert.deepEqual(run({}), run({}));
});
