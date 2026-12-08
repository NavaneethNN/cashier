/**
 * Rule-based daily duty allocation for one team's sheet (client-safe, pure).
 *
 * The admin (duty officer) sets each person's team and shift for the day on the
 * daily roster. The team's TL marks who is available, then chooses each member's area — the Lobby
 * sheet: Lobby table, Lounge (or another section such as Kitchen); the Gold
 * sheet: Gold table, Box Office. `suggestAreas` can pre-fill this by the
 * rotation rules. `autoAllocate` then fills the show table strictly by the
 * rules:
 *  - each slot is worked only by the shifts that see it (Morning: Morning,
 *    Noon and Special show beginning/interval; Mid: Noon, Special and the
 *    Evening interval; Evening: Special finishing, Evening and Night shows);
 *  - each slot's group sizes (B&F | Pass | Backup); with fewer people on
 *    those shifts Pass shrinks first, then Backup; B&F never shrinks;
 *  - TLs never do Pass; nobody has the same role in the same slot as on the
 *    previous day (when that is impossible, as few repeats as possible);
 *  - a common TL (in both teams) is never put in a slot they already hold on
 *    the other team's sheet;
 *  - Lobby only: "BMS & Viben" and "Swiggy / Zomato" go to two different
 *    Lobby associates, each different from yesterday's holder.
 * Results are deterministic: the same choices on the same date give the same
 * sheet. `checkRules` lists rule breaks on any sheet, including hand edits.
 */
import {
  type AllocationData,
  BOX_OFFICE,
  defaultAllocation,
  findLounge,
  type GridRow,
  placedPeople,
  rowShifts,
  rowSize,
  type SectionRef,
  type SheetKind,
  sheetSectionIds,
  sheetSideSections,
  type StaffMember,
} from "./allocation";
import { type Shift, shiftInfo } from "./shifts";

export type RoleKey = "bf" | "pass" | "backup";
export const ROLE_KEYS: RoleKey[] = ["bf", "pass", "backup"];
export const COUNTERS = ["BMS & Viben", "Swiggy / Zomato"] as const;
const ROLE_NAME: Record<RoleKey, string> = { bf: "Beginning & Finishing", pass: "Pass", backup: "Backup" };
/** Area key for a common TL who works only on the other team's sheet today. */
export const AWAY = "away";

type Size = Record<RoleKey, number | null>;

/**
 * Group sizes for a slot given who can work it: Pass shrinks first (and is
 * never more than the associates, as TLs cannot Pass), then Backup; B&F
 * never — `short` says how many B&F places cannot be filled.
 */
export function fitSize(want: Size, people: number, associates: number): Size & { short: number } {
  let f = want.bf ?? 0;
  let p = Math.min(want.pass ?? 0, associates);
  let b = want.backup ?? 0;
  while (f + p + b > people && p > 0) p--;
  while (f + p + b > people && b > 0) b--;
  let short = 0;
  if (f > people) {
    short = f - people;
    f = people;
  }
  return { bf: want.bf === null ? null : f, pass: want.pass === null ? null : p, backup: want.backup === null ? null : b, short };
}

/* ---------------------------------------------------------------- */
/* Reading a sheet                                                   */
/* ---------------------------------------------------------------- */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The role key of a column: by id ("bf", "pass", "backup"), else by position. */
function roleKey(data: AllocationData, roleId: string): RoleKey | null {
  if ((ROLE_KEYS as string[]).includes(roleId)) return roleId as RoleKey;
  const i = data.grid.roles.findIndex((r) => r.id === roleId);
  return ROLE_KEYS[i] ?? null;
}

/** People in a row by role key. */
function rowRoles(data: AllocationData, row: GridRow | undefined): Record<RoleKey, string[] | null> {
  const out: Record<RoleKey, string[] | null> = { bf: null, pass: null, backup: null };
  if (!row) return out;
  for (const [roleId, ids] of Object.entries(row.cells)) {
    const key = roleKey(data, roleId);
    if (key) out[key] = ids;
  }
  return out;
}

/** Wanted sizes of a row by role key. */
function rowWant(data: AllocationData, row: GridRow): Size {
  const sizes = rowSize(row, data.grid.roles.map((r) => r.id));
  const out: Size = { bf: null, pass: null, backup: null };
  for (const [roleId, n] of Object.entries(sizes)) {
    const key = roleKey(data, roleId);
    if (key) out[key] = n;
  }
  return out;
}

/** The same show slot on another sheet (by name). */
const sameRow = (data: AllocationData | null, label: string) => data?.grid.rows.find((r) => norm(r.label) === norm(label));

function gridPeople(data: AllocationData): Set<string> {
  const set = new Set<string>();
  for (const row of data.grid.rows) for (const ids of Object.values(row.cells)) for (const id of ids ?? []) set.add(id);
  return set;
}

/** Everyone working the team's own area: in its table or listed under it. */
function tablePeople(data: AllocationData): Set<string> {
  const set = gridPeople(data);
  if (data.grid.sectionId) for (const id of data.teams[data.grid.sectionId] ?? []) set.add(id);
  return set;
}

function counterHolders(data: AllocationData | null, counter: string): string[] {
  return data?.duties.find((d) => norm(d.label) === norm(counter))?.userIds ?? [];
}

/** People busy in a slot on the other team's sheet (a common TL). */
function busyIn(other: AllocationData | null, label: string): Set<string> {
  const row = sameRow(other, label);
  const set = new Set<string>();
  if (row) for (const ids of Object.values(row.cells)) for (const id of ids ?? []) set.add(id);
  return set;
}

/* ---------------------------------------------------------------- */
/* Auto allocation                                                   */
/* ---------------------------------------------------------------- */

/** Who works where on a sheet: area key → people. Keys: the team section id (its table), side section ids, `post:<id>`, AWAY. */
export type Areas = Record<string, string[]>;

export type AutoInput = {
  kind: SheetKind;
  /** The sheet as it is now: its layout (slots, shifts, sizes) and other duties are kept. */
  current: AllocationData;
  /** The team's active members (a common TL is in both teams). */
  members: StaffMember[];
  /** Members who are also in the other team (common TLs). */
  shared?: string[];
  /** Shift of each person today, set by the admin. */
  shifts: Record<string, Shift>;
  /** Availability marked by the TL for this date. */
  available: string[];
  leave: string[];
  /** Members chosen for each area. */
  areas: Areas;
  /** This team's previous sheet (or the latest earlier one). */
  previous: AllocationData | null;
  /** Earlier sheets of this team, newest first (including `previous`), to share the counters fairly. */
  history: AllocationData[];
  /** The other team's sheet for the same day, if any (to keep a common TL out of slots they already hold). */
  other: AllocationData | null;
  sections: SectionRef[];
  /** Fixed per date, so the same choices always give the same sheet. */
  seed: string;
};

export type AutoResult = { ok: true; data: AllocationData } | { ok: false; errors: string[] };

/** Deterministic random numbers from a string seed (mulberry32). */
function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function* combinations<T>(items: T[], k: number, start = 0, acc: T[] = []): Generator<T[]> {
  if (acc.length === k) return yield [...acc];
  for (let i = start; i <= items.length - (k - acc.length); i++) {
    acc.push(items[i]);
    yield* combinations(items, k, i + 1, acc);
    acc.pop();
  }
}

/** Search limits: small groups are searched exhaustively; big ones are narrowed to stay fast on phones. */
const limits = (people: number) =>
  people <= 6 ? { candidates: 1200, beam: 120 } : people <= 9 ? { candidates: 400, beam: 40 } : { candidates: 200, beam: 20 };

/** Days since a person was last in a set on earlier sheets (Infinity = never). */
function daysSince(history: AllocationData[], pick: (d: AllocationData) => string[], id: string): number {
  const i = history.findIndex((d) => pick(d).includes(id));
  return i === -1 ? Infinity : i;
}

type RowPlan = { size: Size & { short: number }; ids: Record<RoleKey, string[]> };
type SlotPlan = { rows: RowPlan[]; load: Map<string, number>; repeats: number };

/**
 * Fills every slot of the table. Hard: shifts, group sizes, no TL on Pass,
 * not busy on the other sheet. Repeating yesterday's role in a slot costs far
 * more than any evenness gain, so it only happens when no sheet avoids it.
 */
function solveRows(
  layout: AllocationData,
  people: StaffMember[],
  shifts: Record<string, Shift>,
  previous: AllocationData | null,
  other: AllocationData | null,
  random: () => number,
): SlotPlan {
  const ids = people.map((s) => s.id);
  const isTL = people.map((s) => s.role === "TL");
  const rows = layout.grid.rows;
  const { candidates: MAX_CANDIDATES, beam: BEAM } = limits(people.length);

  type Candidate = Record<RoleKey, number[]> & { repeats: number };
  const sizes: (Size & { short: number })[] = [];
  const candidates: Candidate[][] = rows.map((row, r) => {
    const busy = busyIn(other, row.label);
    const allowed = new Set(rowShifts(row));
    const eligible = ids.map((_, i) => i).filter((i) => allowed.has(shifts[ids[i]]) && !busy.has(ids[i]));
    const size = fitSize(rowWant(layout, row), eligible.length, eligible.filter((i) => !isTL[i]).length);
    sizes[r] = size;
    const before = previous ? rowRoles(previous, sameRow(previous, row.label)) : null;
    const had = (key: RoleKey, i: number) => (before?.[key]?.includes(ids[i]) ? 1 : 0);
    const out: Candidate[] = [];
    for (const bf of combinations(eligible, size.bf ?? 0)) {
      const rest1 = eligible.filter((i) => !bf.includes(i));
      for (const pass of combinations(rest1.filter((i) => !isTL[i]), size.pass ?? 0)) {
        const rest2 = rest1.filter((i) => !pass.includes(i));
        for (const backup of combinations(rest2, size.backup ?? 0)) {
          const repeats =
            bf.reduce((t, i) => t + had("bf", i), 0) + pass.reduce((t, i) => t + had("pass", i), 0) + backup.reduce((t, i) => t + had("backup", i), 0);
          out.push({ bf, pass, backup, repeats });
        }
      }
    }
    // Keep the least-repeating candidates when there are very many.
    return shuffle(out, random)
      .sort((a, b) => a.repeats - b.repeats)
      .slice(0, MAX_CANDIDATES);
  });

  type State = { picks: (Candidate | null)[]; load: number[]; roles: number[][]; repeats: number; score: number };
  const scoreOf = (load: number[], roles: number[][], repeats: number) =>
    repeats * 10_000 +
    load.reduce((t, l) => t + l * l, 0) +
    roles.reduce((t, r) => t + r.reduce((u, c) => u + (c * (c - 1)) / 2, 0), 0) * 0.6;
  let beam: State[] = [{ picks: rows.map(() => null), load: ids.map(() => 0), roles: ids.map(() => [0, 0, 0]), repeats: 0, score: 0 }];
  // Hardest slots (fewest options) first.
  const order = rows.map((_, r) => r).sort((a, b) => candidates[a].length - candidates[b].length);
  for (const r of order) {
    const next: State[] = [];
    for (const state of beam) {
      for (const c of candidates[r]) {
        const load = [...state.load];
        const roles = state.roles.map((x) => [...x]);
        ROLE_KEYS.forEach((key, k) =>
          c[key].forEach((i) => {
            load[i] += 1;
            roles[i][k] += 1;
          }),
        );
        const picks = [...state.picks];
        picks[r] = c;
        const repeats = state.repeats + c.repeats;
        next.push({ picks, load, roles, repeats, score: scoreOf(load, roles, repeats) + random() * 0.3 });
      }
    }
    beam = next.sort((a, b) => a.score - b.score).slice(0, BEAM);
  }
  const best = beam[0];
  return {
    rows: rows.map((_, r) => {
      const c = best.picks[r] as Candidate;
      return { size: sizes[r], ids: { bf: c.bf.map((i) => ids[i]), pass: c.pass.map((i) => ids[i]), backup: c.backup.map((i) => ids[i]) } };
    }),
    load: new Map(ids.map((id, i) => [id, best.load[i]])),
    repeats: best.repeats,
  };
}

/** B&F places that cannot be filled with these people in the table (too few on the shifts that see a slot). */
function shortage(layout: AllocationData, people: StaffMember[], shifts: Record<string, Shift>, other: AllocationData | null): number {
  let short = 0;
  for (const row of layout.grid.rows) {
    const allowed = new Set(rowShifts(row));
    const busy = busyIn(other, row.label);
    const eligible = people.filter((s) => allowed.has(shifts[s.id]) && !busy.has(s.id));
    short += fitSize(rowWant(layout, row), eligible.length, eligible.filter((s) => s.role !== "TL").length).short;
  }
  return short;
}

/** The table layout auto allocation fills: the sheet's own if it is shift-aware with the standard columns, else the standard one. */
function layoutFor(kind: SheetKind, current: AllocationData, sections: SectionRef[]): AllocationData {
  const standardRoles = current.grid.roles.length === 3 && ROLE_KEYS.every((k) => current.grid.roles.some((r) => r.id === k));
  const shiftAware = current.grid.rows.length > 0 && current.grid.rows.some((r) => r.shifts);
  if (standardRoles && shiftAware) return current;
  const std = defaultAllocation(sections, kind);
  return { ...current, grid: { ...std.grid, sectionId: current.grid.sectionId ?? std.grid.sectionId } };
}

/**
 * Suggests areas by the rules (the TL confirms or changes them).
 * Lobby sheet: the Lounge gets two people who were not there yesterday —
 * with two TLs, one TL (they swap daily: the TL who was in the Lobby) and one
 * person who was in the Lobby yesterday, picked to leave the fewest repeats.
 * Gold sheet: the Box Office keeps yesterday's people. Other sections (e.g.
 * Kitchen) keep yesterday's people. Everyone else works the team's table.
 */
export function suggestAreas(input: Omit<AutoInput, "areas">): Areas {
  const { kind, current, previous, history, sections, shifts, other } = input;
  const random = rng(input.seed);
  const home = current.grid.sectionId!;
  const available = new Set(input.available);
  let rest = input.members.filter((s) => available.has(s.id)).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const areas: Areas = { [home]: [] };
  const take = (key: string, list: StaffMember[]) => {
    areas[key] = [...(areas[key] ?? []), ...list.map((s) => s.id)];
    rest = rest.filter((s) => !list.includes(s));
  };

  const lounge = kind === "lobby" ? findLounge(sections) : undefined;
  for (const side of sheetSideSections(kind, sections)) {
    if (side.id === lounge?.id) continue;
    const before = new Set(previous?.teams[side.id] ?? []);
    take(side.id, rest.filter((s) => before.has(s.id)));
  }
  for (const post of current.posts ?? []) {
    const before = new Set(previous?.posts?.find((p) => p.id === post.id)?.userIds ?? []);
    take(`post:${post.id}`, rest.filter((s) => before.has(s.id)));
  }

  if (lounge) {
    const prevLounge = new Set(previous?.teams[lounge.id] ?? []);
    const prevTable = previous ? tablePeople(previous) : new Set<string>();
    const loungeDays = (id: string) => daysSince(history, (d) => d.teams[lounge.id] ?? [], id);
    const tls = rest.filter((s) => s.role === "TL");
    const pool = rest.filter((s) => s.role !== "TL" && !prevLounge.has(s.id));
    const preference = (s: StaffMember) => (prevTable.has(s.id) ? 100 : 0) + Math.min(loungeDays(s.id), 60);
    const ranked = [...pool].sort((a, b) => preference(b) - preference(a));
    const layout = layoutFor(kind, current, sections);
    // Never leave a show short of people when another choice would not.
    const shortWithout = (out: StaffMember[]) => shortage(layout, rest.filter((s) => !out.includes(s)), shifts, other);
    if (tls.length >= 2) {
      const tlRank = (t: StaffMember) => (prevLounge.has(t.id) ? 0 : 4) + (prevTable.has(t.id) ? 2 : 0) + Math.min(loungeDays(t.id), 30) / 100;
      // The swap rule comes first: a TL who was in the Lounge yesterday is not picked while another TL is here.
      const fresh = tls.filter((t) => !prevLounge.has(t.id));
      const tlOrder = (fresh.length ? fresh : tls).sort((a, b) => tlRank(b) - tlRank(a));
      const loungeTL = tlOrder.find((t) => shortWithout([t]) === shortWithout([])) ?? tlOrder[0];
      const fewest = Math.min(...ranked.map((p) => shortWithout([loungeTL, p])));
      const options = ranked
        .filter((p) => shortWithout([loungeTL, p]) === fewest)
        .slice(0, 4)
        .map((partner) => ({
          partner,
          repeats: solveRows(layout, rest.filter((s) => s !== loungeTL && s !== partner), shifts, previous, other, random).repeats,
        }));
      const partner = options.sort((a, b) => a.repeats - b.repeats)[0]?.partner;
      take(lounge.id, partner ? [loungeTL, partner] : [loungeTL]);
    } else {
      const pairs: StaffMember[][] = [];
      for (let i = 0; i < ranked.length; i++) for (let j = i + 1; j < ranked.length; j++) pairs.push([ranked[i], ranked[j]]);
      // Pairs come in preference order; take the first that leaves the fewest shows short.
      const best = pairs.length ? pairs.reduce((a, b) => (shortWithout(b) < shortWithout(a) ? b : a)) : ranked.slice(0, 2);
      take(lounge.id, best);
    }
  }
  take(home, rest);
  return areas;
}

export function autoAllocate(input: AutoInput): AutoResult {
  const { kind, current, members, shifts, previous, history, sections, areas, other } = input;
  const random = rng(input.seed);
  const errors: string[] = [];
  const home = current.grid.sectionId;
  if (!home) return { ok: false, errors: ["This sheet has no team section."] };

  const available = new Set(input.available);
  const leave = new Set(input.leave);
  const name = (id: string) => members.find((s) => s.id === id)?.fullName ?? "Someone";
  const unmarked = members.filter((s) => !available.has(s.id) && !leave.has(s.id));
  if (unmarked.length) errors.push(`Mark availability first for: ${unmarked.map((s) => s.fullName).join(", ")}.`);
  const sideIds = sheetSideSections(kind, sections).map((s) => s.id);
  const postKeys = (current.posts ?? []).map((p) => `post:${p.id}`);
  const keys = [home, ...sideIds, ...postKeys, AWAY];
  const chosen = keys.flatMap((k) => areas[k] ?? []);
  const unassigned = members.filter((s) => available.has(s.id) && !chosen.includes(s.id));
  if (unassigned.length) errors.push(`Choose an area for: ${unassigned.map((s) => s.fullName).join(", ")}.`);
  if (chosen.some((id) => leave.has(id))) errors.push("Someone marked not available is in an area.");
  if (new Set(chosen).size !== chosen.length) errors.push("Each member can be in one area only.");
  const shared = new Set(input.shared ?? []);
  for (const id of areas[AWAY] ?? []) if (!shared.has(id)) errors.push(`${name(id)} is only in this team and must work here.`);

  const table = members.filter((s) => (areas[home] ?? []).includes(s.id)).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const noShift = table.filter((s) => !shifts[s.id]);
  if (noShift.length) errors.push(`No shift set for: ${noShift.map((s) => s.fullName).join(", ")}. The admin sets shifts on the Daily Roster.`);
  if (table.length === 0) errors.push("Put at least one member in the table.");
  const tableAssociates = table.filter((s) => s.role !== "TL");
  if (kind === "lobby" && tableAssociates.length < 2) {
    errors.push("The Lobby needs at least 2 associates for the BMS & Viben and Swiggy / Zomato counters.");
  }
  if (errors.length) return { ok: false, errors };

  /* ---- Slots ---- */
  const layout = layoutFor(kind, current, sections);
  const plan = solveRows(layout, table, shifts, previous, other, random);

  /* ---- Counters (Lobby) ---- */
  let pair: [string, string] | null = null;
  if (kind === "lobby") {
    const counterDays = (c: string, id: string) => daysSince(history, (d) => counterHolders(d, c), id);
    let bestValue = -Infinity;
    for (const x of tableAssociates) {
      if (counterHolders(previous, COUNTERS[0]).includes(x.id)) continue;
      for (const y of tableAssociates) {
        if (y === x || counterHolders(previous, COUNTERS[1]).includes(y.id)) continue;
        const value =
          Math.min(counterDays(COUNTERS[0], x.id), 30) +
          Math.min(counterDays(COUNTERS[1], y.id), 30) -
          ((plan.load.get(x.id) ?? 0) + (plan.load.get(y.id) ?? 0)) * 0.1 +
          random() * 0.01;
        if (value > bestValue) {
          bestValue = value;
          pair = [x.id, y.id];
        }
      }
    }
    if (!pair) {
      return { ok: false, errors: ["The counters cannot go to two Lobby associates different from yesterday's holders. Add another associate to the Lobby."] };
    }
  }

  /* ---- Build the sheet ---- */
  const inGrid = new Set(plan.rows.flatMap((r) => [...r.ids.bf, ...r.ids.pass, ...r.ids.backup]));
  const teams: Record<string, string[]> = {};
  for (const sid of sheetSectionIds(home, kind, sections)) teams[sid] = [...(areas[sid] ?? [])];
  teams[home] = table.map((s) => s.id).filter((id) => !inGrid.has(id));
  const basePosts = current.posts ?? (kind === "gold" ? [{ ...BOX_OFFICE, userIds: [] }] : []);

  const data: AllocationData = {
    ...layout,
    teams,
    grid: {
      ...layout.grid,
      sectionId: home,
      rows: layout.grid.rows.map((row, r) => {
        const { size, ids } = plan.rows[r];
        return {
          ...row,
          cells: { bf: size.bf === null ? null : ids.bf, pass: size.pass === null ? null : ids.pass, backup: size.backup === null ? null : ids.backup },
        };
      }),
    },
    posts: basePosts.map((p) => ({ ...p, userIds: [...(areas[`post:${p.id}`] ?? [])] })),
    duties: (() => {
      const duties = current.duties.map((d) => ({ ...d, userIds: d.userIds.filter((id) => !leave.has(id)) }));
      if (pair) {
        COUNTERS.forEach((label, i) => {
          const at = duties.findIndex((d) => norm(d.label) === norm(label));
          if (at === -1) duties.push({ id: crypto.randomUUID(), label, userIds: [pair![i]] });
          else duties[at] = { ...duties[at], userIds: [pair![i]] };
        });
      }
      return duties;
    })(),
    available: [...available],
    leave: [...leave],
  };
  return { ok: true, data };
}

/* ---------------------------------------------------------------- */
/* Rule check (for any sheet, including hand-edited ones)            */
/* ---------------------------------------------------------------- */

export type CheckInput = {
  kind: SheetKind;
  data: AllocationData;
  previous: AllocationData | null;
  members: StaffMember[];
  shifts: Record<string, Shift>;
  sections: SectionRef[];
  /** The other team's sheet for the same day. */
  other?: AllocationData | null;
};

export function checkRules({ kind, data, previous, members, shifts, sections, other = null }: CheckInput): string[] {
  const issues: string[] = [];
  const people = new Map(members.map((s) => [s.id, s]));
  const name = (id: string) => people.get(id)?.fullName ?? "Someone";
  const tl = (id: string) => people.get(id)?.role === "TL";
  const leave = new Set(data.leave ?? []);
  const available = new Set(data.available ?? []);
  const rowLabel = (r: number) => `${r + 1}. ${data.grid.rows[r]?.label ?? ""}`;

  // Availability: everyone marked; everyone available placed (here or on the other sheet); nobody unavailable placed.
  const placed = placedPeople(data);
  const elsewhere = other ? placedPeople(other) : new Set<string>();
  for (const id of leave) if (placed.has(id)) issues.push(`${name(id)} is marked not available but has a duty.`);
  const unmarked = members.filter((s) => !available.has(s.id) && !leave.has(s.id));
  if (unmarked.length) issues.push(`Availability not marked: ${unmarked.map((s) => s.fullName).join(", ")}.`);
  for (const s of members) if (available.has(s.id) && !placed.has(s.id) && !elsewhere.has(s.id)) issues.push(`${s.fullName} is available but not placed.`);

  // Slots: shifts, sizes, TLs, rotation, the other sheet.
  const table = tablePeople(data);
  const noShift = new Set<string>();
  data.grid.rows.forEach((row, r) => {
    const roles = rowRoles(data, row);
    const allowed = new Set(rowShifts(row));
    const busy = busyIn(other, row.label);
    const eligible = [...table].filter((id) => allowed.has(shifts[id]) && !busy.has(id));
    const size = fitSize(rowWant(data, row), eligible.length, eligible.filter((id) => !tl(id)).length);
    if (size.short) issues.push(`${rowLabel(r)}: Beginning & Finishing needs ${size.bf! + size.short} but only ${eligible.length} on the shifts that work it.`);
    const before = previous ? rowRoles(previous, sameRow(previous, row.label)) : null;
    for (const key of ROLE_KEYS) {
      const want = size[key];
      const got = roles[key];
      if (want === null) {
        if (got && got.length) issues.push(`${rowLabel(r)}: ${ROLE_NAME[key]} should be “—”.`);
      } else if ((got?.length ?? 0) !== want) {
        issues.push(`${rowLabel(r)}: ${ROLE_NAME[key]} needs ${want} (has ${got?.length ?? 0}).`);
      }
      for (const id of got ?? []) {
        const shift = shifts[id];
        if (!shift) noShift.add(id);
        else if (!allowed.has(shift)) issues.push(`${rowLabel(r)}: ${name(id)} is on the ${shiftInfo(shift).label} shift, which does not work this slot.`);
        if (busy.has(id)) issues.push(`${rowLabel(r)}: ${name(id)} is in this slot on the other team's sheet too.`);
        if (key === "pass" && tl(id)) issues.push(`${rowLabel(r)}: ${name(id)} is a TL and cannot do Pass.`);
        if (before?.[key]?.includes(id)) issues.push(`${rowLabel(r)}: ${name(id)} had ${ROLE_NAME[key]} here yesterday too.`);
      }
    }
  });
  if (noShift.size) issues.push(`No shift set for: ${[...noShift].map(name).join(", ")} (the admin sets shifts on the Daily Roster).`);

  if (kind === "lobby") {
    // Lounge: 2 people, not there yesterday; with two TLs, one TL in the Lounge and one in the Lobby.
    const lounge = findLounge(sections);
    if (lounge) {
      const loungeIds = data.teams[lounge.id] ?? [];
      if (loungeIds.length !== 2) issues.push(`The Lounge needs 2 people (has ${loungeIds.length}).`);
      for (const id of loungeIds) if (table.has(id)) issues.push(`${name(id)} is in both the Lounge and the Lobby.`);
      for (const id of loungeIds) {
        if ((previous?.teams[lounge.id] ?? []).includes(id)) issues.push(`${name(id)} was in the Lounge yesterday and must be in the Lobby today.`);
      }
      const tlsHere = members.filter((s) => s.role === "TL" && placed.has(s.id));
      if (tlsHere.length >= 2) {
        const loungeTLs = loungeIds.filter(tl);
        if (loungeTLs.length !== 1) issues.push(`With two TLs, the Lounge needs exactly one TL (has ${loungeTLs.length}).`);
        const tableTLs = [...table].filter(tl);
        if (tableTLs.length !== 1) issues.push(`With two TLs, the Lobby needs exactly one TL (has ${tableTLs.length}).`);
      }
    }

    // Counters.
    const holders = COUNTERS.map((c) => counterHolders(data, c));
    COUNTERS.forEach((c, i) => {
      const ids = holders[i];
      if (ids.length !== 1) return void issues.push(`${c} needs exactly one person (has ${ids.length}).`);
      const id = ids[0];
      if (tl(id)) issues.push(`${c}: ${name(id)} is a TL; counters go to associates.`);
      if (!table.has(id)) issues.push(`${c}: ${name(id)} is not in the Lobby.`);
      if (counterHolders(previous, c).includes(id)) issues.push(`${c}: ${name(id)} had it yesterday.`);
    });
    if (holders[0].length === 1 && holders[1].length === 1 && holders[0][0] === holders[1][0]) {
      issues.push(`The two counters must go to different people.`);
    }
  }
  return [...new Set(issues)];
}
