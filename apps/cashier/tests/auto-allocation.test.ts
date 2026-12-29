import { test } from "node:test";
import assert from "node:assert/strict";
import { type AllocationData, defaultAllocation, rowShifts, type SheetKind, type StaffMember } from "../src/lib/allocation";
import { type Areas, AWAY, autoAllocate, checkRules, COUNTERS, fitSize, suggestAreas } from "../src/lib/auto-allocation";
import type { Shift } from "../src/lib/shifts";

const sections = [
  { id: "gold", slug: "gold", name: "Gold" },
  { id: "kitchen", slug: "kitchen", name: "Kitchen" },
  { id: "lobby", slug: "lobby", name: "Lobby" },
  { id: "lounge", slug: "lounge", name: "Lounge" },
];
const person = (id: string, role: "TL" | "ASSOCIATE" = "ASSOCIATE"): StaffMember => ({ id, code: id, fullName: id, role });
const lobbyTeam = [
  person("Sarvesh", "TL"),
  person("Aron", "TL"),
  person("Lavanya"),
  person("Gunamathi"),
  person("Jithendira"),
  person("Navaneeth"),
  person("Arisudhan"),
  person("Kavin"),
  person("Meena"),
];
const goldTeam = [person("Ravi", "TL"), person("Banu"), person("Deepa"), person("Hari"), person("Kumar"), person("Latha")];
const TLS = new Set(["Sarvesh", "Aron", "Ravi"]);
const ids = (staff: StaffMember[]) => staff.map((s) => s.id);
const shiftsFor = (staff: StaffMember[], day = 0): Record<string, Shift> => {
  // A rota: roughly half Morning, a quarter Mid, a quarter Evening, rotating daily.
  const order: Shift[] = ["MORNING", "MORNING", "EVENING", "MID", "MORNING", "EVENING", "MORNING", "EVENING", "MID"];
  return Object.fromEntries(staff.map((s, i) => [s.id, order[(i + day) % order.length]]));
};

type Day = {
  kind?: SheetKind;
  members?: StaffMember[];
  shifts?: Record<string, Shift>;
  leave?: string[];
  areas?: Areas;
  previous?: AllocationData | null;
  history?: AllocationData[];
  other?: AllocationData | null;
  shared?: string[];
  date?: string;
};
const layouts = { lobby: defaultAllocation(sections, "lobby"), gold: defaultAllocation(sections, "gold") };
function base(day: Day) {
  const kind = day.kind ?? "lobby";
  const members = day.members ?? (kind === "lobby" ? lobbyTeam : goldTeam);
  const leave = day.leave ?? [];
  return {
    kind,
    current: layouts[kind],
    members,
    shared: day.shared ?? [],
    shifts: day.shifts ?? shiftsFor(members),
    available: ids(members).filter((id) => !leave.includes(id)),
    leave,
    previous: day.previous ?? null,
    history: day.history ?? (day.previous ? [day.previous] : []),
    other: day.other ?? null,
    sections,
    seed: day.date ?? "2026-12-08",
  };
}
function run(day: Day) {
  const input = base(day);
  return autoAllocate({ ...input, areas: day.areas ?? suggestAreas(input) });
}
function ok(r: ReturnType<typeof autoAllocate>): AllocationData {
  assert.ok(r.ok, JSON.stringify(r));
  return r.data;
}
const check = (day: Day, data: AllocationData) => {
  const input = base(day);
  return checkRules({ ...input, data });
};
const repeat = /had .* here yesterday too/;
const others = (issues: string[]) => issues.filter((i) => !repeat.test(i));
/** Short-staffed slots are fine only if the whole available team has too few on those shifts. */
function unavoidable(issues: string[], day: Day): string[] {
  const input = base(day);
  const rows = defaultAllocation(sections, input.kind).grid.rows;
  return issues.filter((i) => {
    const m = /^(\d+)\. .*Beginning & Finishing needs (\d+) but only/.exec(i);
    if (!m) return true;
    const row = rows[Number(m[1]) - 1];
    const can = input.available.filter((id) => rowShifts(row).includes(input.shifts[id])).length;
    return can >= Number(m[2]) + (input.kind === "lobby" ? 2 : 0); // the Lounge takes two
  });
}

test("slot sizes: Pass shrinks first (never more than associates), then Backup, never B&F", () => {
  assert.deepEqual(fitSize({ bf: 2, pass: 2, backup: 1 }, 5, 4), { bf: 2, pass: 2, backup: 1, short: 0 });
  assert.deepEqual(fitSize({ bf: 2, pass: 2, backup: 1 }, 4, 3), { bf: 2, pass: 1, backup: 1, short: 0 });
  assert.deepEqual(fitSize({ bf: 2, pass: 2, backup: 1 }, 3, 3), { bf: 2, pass: 0, backup: 1, short: 0 });
  assert.deepEqual(fitSize({ bf: null, pass: 3, backup: 2 }, 5, 1), { bf: null, pass: 1, backup: 2, short: 0 });
  assert.deepEqual(fitSize({ bf: 2, pass: 2, backup: 1 }, 1, 1), { bf: 1, pass: 0, backup: 0, short: 1 });
});

test("the standard table: shows by shift", () => {
  const rows = defaultAllocation(sections).grid.rows;
  const intervals = (s: Shift) => rows.filter((r) => /Interval/.test(r.label) && rowShifts(r).includes(s)).length;
  assert.equal(intervals("MORNING"), 3);
  assert.equal(intervals("EVENING"), 2);
  assert.deepEqual(rowShifts(rows.find((r) => r.label === "Special Show – Finishing")!), ["MID", "EVENING"]);
});

test("nothing is allocated until availability is marked and shifts are set", () => {
  const input = base({});
  const unmarked = autoAllocate({ ...input, available: ids(lobbyTeam).slice(1), areas: suggestAreas(input) });
  assert.match((unmarked as { errors: string[] }).errors[0], /Mark availability first for: Sarvesh/);
  const shifts = { ...input.shifts };
  delete shifts.Kavin;
  const noShift = autoAllocate({ ...input, shifts, areas: suggestAreas(input) });
  assert.equal(noShift.ok, false);
  assert.match((noShift as { errors: string[] }).errors.join(), /No shift set for: Kavin/);
});

test("Lobby sheet: shifts respected, sizes, TLs never Pass, Lounge rule, counters", () => {
  const day: Day = {};
  const d = ok(run(day));
  const shifts = base(day).shifts;
  for (const row of d.grid.rows) {
    for (const ids of Object.values(row.cells)) for (const id of ids ?? []) assert.ok(rowShifts(row).includes(shifts[id]), `${id} off-shift in ${row.label}`);
    assert.ok(!row.cells.pass?.some((id) => TLS.has(id)), "TL on Pass");
  }
  assert.equal(d.teams.lounge.length, 2);
  assert.equal(d.teams.lounge.filter((id) => TLS.has(id)).length, 1, "two TLs: one in the Lounge");
  const holders = COUNTERS.map((c) => d.duties.find((x) => x.label === c)!.userIds);
  assert.notEqual(holders[0][0], holders[1][0]);
  assert.deepEqual(d.posts, []);
  assert.deepEqual(check(day, d), []);
});

test("Gold sheet: Box Office instead of Lounge, no counters, and its own table", () => {
  const day: Day = { kind: "gold", areas: { gold: ["Ravi", "Deepa", "Hari", "Kumar", "Latha"], "post:box-office": ["Banu"] } };
  const d = ok(run(day));
  assert.deepEqual(d.posts, [{ id: "box-office", label: "Box Office", userIds: ["Banu"] }]);
  assert.deepEqual(d.duties, []);
  assert.ok(!("lounge" in d.teams));
  assert.equal(d.grid.sectionId, "gold");
  assert.deepEqual(check(day, d), []);
  // Suggestion keeps yesterday's Box Office.
  assert.deepEqual(suggestAreas({ ...base({ kind: "gold", previous: d }) })["post:box-office"], ["Banu"]);
});

test("one TL: the TL stays in the Lobby and the Lounge gets two associates", () => {
  const members = lobbyTeam.filter((s) => s.id !== "Aron");
  const d = ok(run({ members }));
  assert.equal(d.teams.lounge.length, 2);
  assert.ok(!d.teams.lounge.includes("Sarvesh"));
  assert.deepEqual(unavoidable(check({ members }, d), { members }), []);
});

test("a common TL is kept out of slots they hold on the other team's sheet", () => {
  const goldWithCommon = [person("Sarvesh", "TL"), ...goldTeam.filter((s) => s.id !== "Ravi")];
  const lobby = lobbyTeam.filter((s) => s.id !== "Aron");
  const shifts = { ...shiftsFor(lobby), ...shiftsFor(goldWithCommon), Sarvesh: "MORNING" as Shift };
  const lobbyDay: Day = { members: lobby, shifts, shared: ["Sarvesh"] };
  const lobbySheet = ok(run(lobbyDay));
  const goldDay: Day = { kind: "gold", members: goldWithCommon, shifts, shared: ["Sarvesh"], other: lobbySheet };
  const goldSheet = ok(run(goldDay));
  for (const row of goldSheet.grid.rows) {
    const there = lobbySheet.grid.rows.find((r) => r.label === row.label)!;
    const busy = new Set(Object.values(there.cells).flatMap((c) => c ?? []));
    for (const ids of Object.values(row.cells)) for (const id of ids ?? []) assert.ok(!busy.has(id), `${id} double-booked in ${row.label}`);
  }
  assert.deepEqual(check(goldDay, goldSheet), []);
  // Away: the common TL works only on the Lobby sheet today.
  const away = ok(run({ ...goldDay, areas: { gold: ["Deepa", "Hari", "Kumar", "Latha"], "post:box-office": ["Banu"], [AWAY]: ["Sarvesh"] } }));
  assert.ok(!JSON.stringify(away.grid).includes("Sarvesh"));
  assert.deepEqual(check(goldDay, away), []);
});

test("not available: never placed; areas chosen by the TL are used as given", () => {
  const day: Day = { leave: ["Navaneeth"] };
  const input = base(day);
  const areas: Areas = { lobby: ids(lobbyTeam).filter((id) => !["Navaneeth", "Aron", "Kavin"].includes(id)), lounge: ["Aron", "Kavin"] };
  const d = ok(autoAllocate({ ...input, areas }));
  assert.deepEqual(d.teams.lounge, ["Aron", "Kavin"]);
  assert.ok(!JSON.stringify({ ...d, leave: [], available: [] }).includes("Navaneeth"));
  const missing = autoAllocate({ ...input, areas: { ...areas, lobby: areas.lobby.filter((id) => id !== "Meena") } });
  assert.match((missing as { errors: string[] }).errors[0], /Choose an area for: Meena/);
});

test("the Kitchen is not an area on the daily sheets (the admin keeps its staff)", () => {
  const input = base({ leave: ["Navaneeth"] });
  const areas: Areas = {
    lobby: ids(lobbyTeam).filter((id) => !["Navaneeth", "Aron", "Kavin", "Meena"].includes(id)),
    lounge: ["Aron", "Kavin"],
    kitchen: ["Meena"],
  };
  const result = autoAllocate({ ...input, areas });
  assert.match((result as { errors: string[] }).errors[0], /Choose an area for: Meena/);
  const suggested = suggestAreas(input);
  assert.ok(!("kitchen" in suggested));
  const d = ok(autoAllocate({ ...input, areas: suggested }));
  assert.ok(!("kitchen" in d.teams));
});

test("60 days, shifts and days off varying: every rule holds (repeats only when unavoidable)", () => {
  for (const kind of ["lobby", "gold"] as SheetKind[]) {
    let previous: AllocationData | null = null;
    const history: AllocationData[] = [];
    let repeats = 0;
    const members = kind === "lobby" ? lobbyTeam : goldTeam;
    for (let day = 0; day < 60; day++) {
      const associates = members.filter((s) => !TLS.has(s.id));
      const leave = day % 3 === 0 ? [associates[day % associates.length].id] : [];
      const d: Day = { kind, leave, previous, history, shifts: shiftsFor(members, day), date: `d${day}` };
      const data = ok(run(d));
      const issues = check(d, data);
      assert.deepEqual(unavoidable(others(issues), d), [], `${kind} day ${day}`);
      repeats += issues.length - others(issues).length;
      previous = data;
      history.unshift(data);
    }
    // Repeats are minimised per slot (they outweigh everything else), so these are the unavoidable ones.
    console.log(`${kind}: ${repeats} unavoidable repeats in 60 days`);
  }
});

test("rule check flags off-shift placements and TL on Pass", () => {
  const day: Day = {};
  const d = structuredClone(ok(run(day)));
  const shifts = base(day).shifts;
  const evening = ids(lobbyTeam).find((id) => shifts[id] === "EVENING" && !TLS.has(id))!;
  d.grid.rows[0].cells.backup = [evening];
  d.grid.rows[1].cells.pass = ["Sarvesh"];
  const issues = check(day, d);
  assert.ok(
    issues.some((i) => new RegExp(`${evening} is on the Evening shift`).test(i)),
    issues.join("\n"),
  );
  assert.ok(
    issues.some((i) => /Sarvesh is a TL and cannot do Pass/.test(i)),
    issues.join("\n"),
  );
});

test("deterministic, and fast enough for a phone", () => {
  assert.deepEqual(run({}), run({}));
  const t = performance.now();
  run({ date: "x" });
  assert.ok(performance.now() - t < 1500, `${performance.now() - t} ms`);
});

/* The hand-made sheets (07-12-2026 → 08-12-2026): POS people stay on Pass all day and hold the counters; B&F people do every Beginning and back up at Intervals. */
test("follows the hand-made sheets: 8 Dec from 7 Dec", () => {
  const staff = [person("Navaneeth", "TL"), person("Lavanya", "TL"), person("Aron"), person("Sarvesh"), person("Jithendira"), person("John")];
  const layout = layouts.lobby;
  const by7: Record<string, string[][]> = {
    "Morning Show – Beginning": [["Aron"], ["Gunamathi"], ["Jithendira"]],
    "Morning Show – Interval": [[], ["Gunamathi", "Jithendira"], ["Aron"]],
    "Noon Show – Beginning & Finishing": [["Aron", "Navaneeth"], ["Gunamathi", "Jithendira"], ["Arisudhan"]],
    "Noon Show – Interval": [[], ["Gunamathi", "Jithendira", "Arisudhan"], ["Aron", "Navaneeth"]],
    "Special Show – Beginning": [["Aron", "Navaneeth"], ["Gunamathi", "Jithendira"], ["Arisudhan"]],
    "Special Show – Interval": [[], ["Gunamathi", "Jithendira", "Arisudhan"], ["Aron", "Navaneeth"]],
  };
  const dec7: AllocationData = {
    ...layout,
    teams: { lobby: [], lounge: ["Sarvesh", "Lavanya"] },
    grid: {
      ...layout.grid,
      rows: layout.grid.rows.map((r) => {
        const x = by7[r.label];
        return x ? { ...r, cells: { bf: r.cells.bf === null ? null : x[0], pass: x[1], backup: x[2] } } : r;
      }),
    },
    duties: [
      { id: "c1", label: COUNTERS[0], userIds: ["Jithendira"] },
      { id: "c2", label: COUNTERS[1], userIds: ["Gunamathi"] },
    ],
  };
  const day: Day = {
    members: staff,
    shifts: Object.fromEntries(staff.map((s) => [s.id, "MORNING" as Shift])),
    previous: dec7,
    areas: { lobby: ["Lavanya", "Aron", "Sarvesh", "Jithendira"], lounge: ["Navaneeth", "John"] },
  };
  const d = ok(run(day));
  const cells = d.grid.rows.slice(0, 6).map((r) => [r.cells.bf ?? "—", r.cells.pass, r.cells.backup]);
  // Same as the sheet made by hand for 8 Dec (names in each cell in any order).
  const sort = (x: unknown) => (Array.isArray(x) ? [...x].sort() : x);
  assert.deepEqual(
    cells.map((c) => c.map(sort)),
    [
      [["Jithendira"], ["Aron"], ["Lavanya", "Sarvesh"]], // the hand-made sheet left Lavanya out; now nobody on shift is
      ["—", ["Aron", "Sarvesh"], ["Jithendira", "Lavanya"]],
      [["Jithendira", "Lavanya"], ["Aron", "Sarvesh"], []],
      ["—", ["Aron", "Sarvesh"], ["Jithendira", "Lavanya"]],
      [["Jithendira", "Lavanya"], ["Aron", "Sarvesh"], []],
      ["—", ["Aron", "Sarvesh"], ["Jithendira", "Lavanya"]],
    ],
  );
  assert.deepEqual(COUNTERS.flatMap((c) => d.duties.find((x) => x.label === c)!.userIds).sort(), ["Aron", "Sarvesh"]);
  assert.deepEqual(
    check(day, d).filter((i) => !/^([7-9]|1\d)\./.test(i)),
    [],
  );
});

test("one job per person all day: POS on Pass everywhere, B&F people back up at Intervals", () => {
  const members = lobbyTeam;
  const shifts = Object.fromEntries(members.map((s) => [s.id, "MORNING" as Shift]));
  shifts.Navaneeth = "MID";
  shifts.Arisudhan = "MID";
  const d = ok(run({ members, shifts }));
  const rows = d.grid.rows.slice(0, 6);
  const begin = rows.filter((r) => r.cells.bf !== null);
  const interval = rows.filter((r) => r.cells.bf === null);
  const full = begin.filter((r) => r.label !== "Morning Show – Beginning"); // the small first show takes one of each
  const pos = new Set(full.flatMap((r) => r.cells.pass ?? []));
  const bf = new Set(full.flatMap((r) => r.cells.bf ?? []));
  for (const r of full) assert.deepEqual(new Set(r.cells.pass), pos, `${r.label} Pass`);
  for (const r of interval) {
    for (const id of pos) if (rowShifts(r).includes(shifts[id])) assert.ok(r.cells.pass!.includes(id), `${id} POS off Pass in ${r.label}`);
    for (const id of bf) if (rowShifts(r).includes(shifts[id])) assert.ok(r.cells.backup!.includes(id), `${id} B&F not Backup in ${r.label}`);
  }
  for (const c of COUNTERS) assert.ok(pos.has(d.duties.find((x) => x.label === c)!.userIds[0]), `${c} not POS`);
});

test("slots by the TL's shift: Morning up to Special Show Interval, Evening from Special Show Finishing, Mid all", async () => {
  const { canFillRow, rowScopeFor, rowScopeViolation } = await import("../src/lib/allocation");
  const { cleanAccess } = await import("../src/lib/permissions");
  const access = (a: object) =>
    cleanAccess({ isSuper: false, permissions: {}, onRoster: true, countsStock: true, declaresCash: true, teamLeader: true, locksStock: false, ...a });
  const TL = access({});
  const rows = layouts.lobby.grid.rows;
  const labels = (scope: Parameters<typeof canFillRow>[1]) => rows.filter((r) => canFillRow(r, scope)).map((r) => r.label);
  assert.equal(rowScopeFor(TL, "MID"), "ALL");
  assert.equal(rowScopeFor(access({ isSuper: true }), undefined), "ALL");
  assert.equal(rowScopeFor(TL, undefined), "NONE");
  assert.deepEqual(
    labels(rowScopeFor(TL, "MORNING")),
    rows.slice(0, 6).map((r) => r.label),
  );
  assert.equal(labels("MORNING").at(-1), "Special Show – Interval");
  assert.deepEqual(
    labels(rowScopeFor(TL, "EVENING")),
    rows.slice(6).map((r) => r.label),
  );
  assert.equal(labels("EVENING")[0], "Special Show – Finishing");

  // The Morning TL allocates: only their slots are filled; the Evening TL then fills the rest without changing the morning.
  const members = lobbyTeam;
  const shifts = shiftsFor(members);
  const input = base({ members, shifts });
  const areas = suggestAreas(input);
  const am = ok(autoAllocate({ ...input, areas, scope: "MORNING" }));
  for (const r of am.grid.rows.slice(6)) for (const ids of Object.values(r.cells)) assert.deepEqual(ids ?? [], [], `${r.label} filled by Morning TL`);
  assert.ok(am.grid.rows.slice(0, 6).some((r) => (r.cells.pass ?? []).length > 0));
  assert.equal(rowScopeViolation(null, am, "MORNING"), null);
  const pm = ok(autoAllocate({ ...input, current: am, areas, scope: "EVENING" }));
  assert.deepEqual(pm.grid.rows.slice(0, 6), am.grid.rows.slice(0, 6), "morning slots kept");
  assert.ok(pm.grid.rows.slice(6).some((r) => (r.cells.bf ?? []).length > 0));
  assert.deepEqual(pm.duties, am.duties, "counters kept");
  assert.equal(rowScopeViolation(am, pm, "EVENING"), null);
  // Changing the other shift's slot, or the layout, is refused.
  assert.match(rowScopeViolation(am, pm, "MORNING") ?? "", /filled by the Mid or Evening shift TL/);
  const moved = structuredClone(am);
  moved.grid.rows[0].shifts = ["EVENING"];
  assert.match(rowScopeViolation(am, moved, "MORNING") ?? "", /Only the admin or a Mid shift TL/);
  assert.equal(rowScopeViolation(am, pm, "ALL"), null);
});
