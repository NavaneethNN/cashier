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
 *  - as on the hand-made sheets, each person has one job for the day: POS
 *    (Pass at every show, and the counters), B&F (Beginning & Finishing at
 *    Beginnings, Backup at Intervals) or the rest (Backup at Beginnings, Pass
 *    at Intervals); jobs rotate between days;
 *  - B&F and Pass take their group sizes (B&F never short while anyone on
 *    the shift is free); everyone else on the shift is Backup, so nobody on
 *    shift is left out of a show;
 *  - TLs never do Pass; nobody has the same role in the same slot as on the
 *    previous day (when that is impossible, as few repeats as possible);
 *  - a common TL (in both teams) is never put in a slot they already hold on
 *    the other team's sheet;
 *  - Lobby only: "BMS & Viben" and "Swiggy / Zomato" go to two different
 *    Lobby associates — the POS people — each different from yesterday's holder.
 * Results are deterministic: the same choices on the same date give the same
 * sheet. `checkRules` lists rule breaks on any sheet, including hand edits.
 */
import {
  type AllocationData,
  BOX_OFFICE,
  defaultAllocation,
  canFillRow,
  findLounge,
  type GridRow,
  placedPeople,
  rowShifts,
  rowSize,
  type RowScope,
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
  const sizes = rowSize(
    row,
    data.grid.roles.map((r) => r.id),
  );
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
  /** Slots the person allocating may fill (by their shift); the others are kept as they are. Default: all. */
  scope?: RowScope;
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

/** Days since a person was last in a set on earlier sheets (Infinity = never). */
function daysSince(history: AllocationData[], pick: (d: AllocationData) => string[], id: string): number {
  const i = history.findIndex((d) => pick(d).includes(id));
  return i === -1 ? Infinity : i;
}

/** A person's job for the whole day (the manual sheets keep it all day; it rotates between days). */
export type Crew = "pos" | "bf" | "float";
const CREWS: Crew[] = ["pos", "bf", "float"];

type RowPlan = { size: Size & { short: number }; ids: Record<RoleKey, string[]> };
type SlotPlan = { rows: RowPlan[]; load: Map<string, number>; repeats: number; crew: Map<string, Crew> };

/** Scores, most important first: B&F places left empty, repeats of yesterday, crew mixing. */
const W = { short: 1_000_000, repeat: 10_000, counters: 2_000, mixed: 100, extra: 3, idle: 1 };

/**
 * Fills every slot of the table the way the duty sheets are made by hand:
 * each person has one job for the day —
 *  - POS: Pass at every show (Beginning and Interval) and the counters;
 *  - B&F: Beginning & Finishing at every Beginning, Backup at Intervals;
 *  - the rest (float): Backup at Beginnings, Pass at Intervals.
 * B&F and Pass take their group sizes; everyone else on the shift is Backup
 * (nobody on shift is left out of a show). Jobs are chosen per
 * day so nobody has yesterday's role in a slot (only when unavoidable), B&F is
 * never short, and the fewest places are filled from another job. Hard: shifts,
 * no TL on Pass, not busy on the other sheet.
 */
function solveRows(
  layout: AllocationData,
  people: StaffMember[],
  shifts: Record<string, Shift>,
  previous: AllocationData | null,
  other: AllocationData | null,
  random: () => number,
  wantCounters = false,
  /** Slots kept as they are (filled by a TL on another shift). */
  fixed: Set<string> = new Set(),
): SlotPlan {
  const n = people.length;
  const ids = people.map((s) => s.id);
  const isTL = people.map((s) => s.role === "TL");
  const rows = layout.grid.rows.map((row) => {
    const busy = busyIn(other, row.label);
    const allowed = new Set(rowShifts(row));
    const present = ids.map((_, i) => i).filter((i) => allowed.has(shifts[ids[i]]) && !busy.has(ids[i]));
    const want = rowWant(layout, row);
    const before = previous ? rowRoles(previous, sameRow(previous, row.label)) : null;
    const had = (key: RoleKey) => new Set((before?.[key] ?? []).map((id) => ids.indexOf(id)).filter((i) => i >= 0));
    const kept = fixed.has(row.id) ? rowRoles(layout, row) : null;
    const at = (key: RoleKey) => (kept?.[key] ?? []).map((id) => ids.indexOf(id)).filter((i) => i >= 0);
    return {
      want,
      present,
      begin: want.bf !== null,
      had: { bf: had("bf"), pass: had("pass"), backup: had("backup") },
      kept: kept && { cells: kept, bf: at("bf"), pass: at("pass"), backup: at("backup") },
    };
  });

  /** One sheet for a given job per person, with its score. */
  const fill = (job: number[]) => {
    let short = 0;
    let repeats = 0;
    let mixed = 0;
    let extra = 0;
    let idle = 0;
    const plans: RowPlan[] = rows.map(({ want, present, begin, had, kept }) => {
      if (kept) {
        // Kept as filled by the other shift's TL: jobs today should match it (POS on Pass; B&F at Beginnings, Backup at Intervals).
        const off = begin
          ? kept.bf.filter((i) => job[i] !== 1).length + kept.pass.filter((i) => job[i] !== 0).length + kept.backup.filter((i) => job[i] === 1).length
          : kept.pass.filter((i) => job[i] === 1).length + kept.backup.filter((i) => job[i] === 0).length;
        mixed += off;
        const c = kept.cells;
        return {
          size: { bf: c.bf && c.bf.length, pass: c.pass && c.pass.length, backup: c.backup && c.backup.length, short: 0 },
          ids: { bf: c.bf ?? [], pass: c.pass ?? [], backup: c.backup ?? [] },
        };
      }
      const by = (j: number) => present.filter((i) => job[i] === j);
      const [pos, bfCrew, float] = [by(0), by(1), by(2)];
      const used = new Set<number>();
      const take = (pool: number[], k: number, ok: (i: number) => boolean = () => true) => {
        const out: number[] = [];
        for (const i of pool) {
          if (out.length >= k) break;
          if (used.has(i) || !ok(i)) continue;
          out.push(i);
          used.add(i);
        }
        return out;
      };
      const assoc = (i: number) => !isTL[i];
      let bf: number[] = [];
      let pass: number[] = [];
      let backup: number[] = [];
      let size: Size & { short: number };
      if (begin) {
        const bfN = Math.min(want.bf ?? 0, present.length);
        bf = take(bfCrew, bfN);
        const own = bf.length;
        // Short of B&F people: a TL from the rest first, then anyone in the rest, then POS.
        for (const [pool, ok] of [
          [float, (i: number) => isTL[i]],
          [float, undefined],
          [pos, undefined],
        ] as const)
          bf.push(...take(pool, bfN - bf.length, ok));
        mixed += bf.length - own;
        extra += Math.max(0, bfCrew.length - bfN);
        const passN = want.pass ?? 0;
        pass = take(pos, passN, assoc);
        const ownPass = pass.length;
        pass.push(...take(float, passN - pass.length, assoc));
        pass.push(...take(bfCrew, passN - pass.length, assoc));
        mixed += pass.length - ownPass;
        extra += Math.max(0, pos.length - passN);
        // Everyone else on the shift backs up: nobody on shift is left out of a show.
        const rest = [...float, ...pos, ...bfCrew].filter((i) => !used.has(i));
        backup = want.backup === null ? [] : take(rest, rest.length);
        idle += rest.length - backup.length;
        size = {
          bf: want.bf === null ? null : bf.length,
          pass: want.pass === null ? null : pass.length,
          backup: want.backup === null ? null : backup.length,
          short: (want.bf ?? 0) - bf.length,
        };
        short += size.short;
      } else {
        // Interval: everyone on the shift is in the cafe — POS and the rest on Pass, B&F people on Backup.
        pass = want.pass === null ? [] : take([...pos, ...float], want.pass, assoc);
        backup = want.backup === null ? [] : [...bfCrew, ...float, ...pos].filter((i) => !used.has(i));
        backup.forEach((i) => used.add(i));
        idle += present.length - used.size;
        size = { bf: null, pass: want.pass === null ? null : pass.length, backup: want.backup === null ? null : backup.length, short: 0 };
      }
      repeats += bf.filter((i) => had.bf.has(i)).length + pass.filter((i) => had.pass.has(i)).length + backup.filter((i) => had.backup.has(i)).length;
      return { size, ids: { bf: bf.map((i) => ids[i]), pass: pass.map((i) => ids[i]), backup: backup.map((i) => ids[i]) } };
    });
    // The Lobby counters go to two POS associates.
    const posAssoc = job.filter((j, i) => j === 0 && !isTL[i]).length;
    const counterGap = wantCounters ? Math.max(0, Math.min(2, n - isTL.filter(Boolean).length) - posAssoc) : 0;
    const score = short * W.short + repeats * W.repeat + counterGap * W.counters + mixed * W.mixed + extra * W.extra + idle * W.idle;
    return { plans, repeats, score };
  };

  // Every job choice when the group is small; otherwise local search from several starts (all seeded).
  const choices = (i: number) => (isTL[i] ? [1, 2] : [0, 1, 2]);
  let best: { job: number[]; score: number; plans: RowPlan[]; repeats: number } | null = null;
  const consider = (job: number[]) => {
    const r = fill(job);
    const score = r.score + random() * 0.5;
    if (!best || score < best.score) best = { job: [...job], score, plans: r.plans, repeats: r.repeats };
    return score;
  };
  const space = ids.reduce((t, _, i) => t * choices(i).length, 1);
  if (space <= 30_000) {
    const job = ids.map(() => 0);
    const walk = (i: number) => {
      if (i === n) return void consider(job);
      for (const c of choices(i)) {
        job[i] = c;
        walk(i + 1);
      }
    };
    walk(0);
  } else {
    for (let start = 0; start < 24; start++) {
      const job = ids.map((_, i) => choices(i)[Math.floor(random() * choices(i).length)]);
      let current = consider(job);
      for (let improved = true; improved;) {
        improved = false;
        for (let i = 0; i < n; i++) {
          const keep = job[i];
          for (const c of choices(i)) {
            if (c === keep) continue;
            job[i] = c;
            const score = consider(job);
            if (score < current) {
              current = score;
              improved = true;
              break;
            }
            job[i] = keep;
          }
        }
      }
    }
  }
  const { job, plans, repeats } = best!;
  const load = new Map(ids.map((id) => [id, 0]));
  for (const p of plans) for (const key of ROLE_KEYS) for (const id of p.ids[key]) load.set(id, load.get(id)! + 1);
  return { rows: plans, load, repeats, crew: new Map(ids.map((id, i) => [id, CREWS[job[i]]])) };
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
    take(
      side.id,
      rest.filter((s) => before.has(s.id)),
    );
  }
  for (const post of current.posts ?? []) {
    const before = new Set(previous?.posts?.find((p) => p.id === post.id)?.userIds ?? []);
    take(
      `post:${post.id}`,
      rest.filter((s) => before.has(s.id)),
    );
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
    const shortWithout = (out: StaffMember[]) =>
      shortage(
        layout,
        rest.filter((s) => !out.includes(s)),
        shifts,
        other,
      );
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
          repeats: solveRows(
            layout,
            rest.filter((s) => s !== loungeTL && s !== partner),
            shifts,
            previous,
            other,
            random,
          ).repeats,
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
  if (noShift.length) errors.push(`No shift set for: ${noShift.map((s) => s.fullName).join(", ")}. The admin sets shifts on the Duty Roster.`);
  if (table.length === 0) errors.push("Put at least one member in the table.");
  const tableAssociates = table.filter((s) => s.role !== "TL");
  if (kind === "lobby" && tableAssociates.length < 2) {
    errors.push("The Lobby needs at least 2 CREs for the BMS & Viben and Swiggy / Zomato counters.");
  }
  if (errors.length) return { ok: false, errors };

  /* ---- Slots ---- */
  const layout = layoutFor(kind, current, sections);
  const scope = input.scope ?? "ALL";
  const fixed = new Set(layout.grid.rows.filter((r) => !canFillRow(r, scope)).map((r) => r.id));
  const plan = solveRows(layout, table, shifts, previous, other, random, kind === "lobby", fixed);

  /* ---- Counters (Lobby) ---- */
  let pair: [string, string] | null = null;
  // A TL filling only part of the day keeps counters already given out (to people still in the table).
  const given = COUNTERS.map((c) => counterHolders(current, c));
  const keepCounters = fixed.size > 0 && given.every((ids) => ids.length === 1 && tableAssociates.some((s) => s.id === ids[0])) && given[0][0] !== given[1][0];
  if (keepCounters) pair = [given[0][0], given[1][0]];
  else if (kind === "lobby") {
    const counterDays = (c: string, id: string) => daysSince(history, (d) => counterHolders(d, c), id);
    let bestValue = -Infinity;
    // The POS people hold the counters (as on the hand-made sheets); anyone else only when that breaks a rule.
    const pos = (s: StaffMember) => (plan.crew.get(s.id) === "pos" ? 1000 : 0);
    for (const x of tableAssociates) {
      if (counterHolders(previous, COUNTERS[0]).includes(x.id)) continue;
      for (const y of tableAssociates) {
        if (y === x || counterHolders(previous, COUNTERS[1]).includes(y.id)) continue;
        const value =
          pos(x) +
          pos(y) +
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
      return { ok: false, errors: ["The counters cannot go to two Lobby CREs different from yesterday's holders. Add another CRE to the Lobby."] };
    }
  }

  /* ---- Build the sheet ---- */
  const inGrid = new Set(plan.rows.flatMap((r) => [...r.ids.bf, ...r.ids.pass, ...r.ids.backup]));
  const teams: Record<string, string[]> = {};
  for (const sid of sheetSectionIds(home, kind, sections)) teams[sid] = [...(areas[sid] ?? [])];
  // Not in a slot: listed under the table — except people the other shift's TL will place in their slots.
  const later = new Set(
    layout.grid.rows.filter((r) => fixed.has(r.id)).flatMap((r) => table.filter((s) => rowShifts(r).includes(shifts[s.id])).map((s) => s.id)),
  );
  teams[home] = table.map((s) => s.id).filter((id) => !inGrid.has(id) && !later.has(id));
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
    const want = rowWant(data, row);
    const inRow = new Set(ROLE_KEYS.flatMap((k) => roles[k] ?? []));
    const idle = eligible.filter((id) => !inRow.has(id));
    const begin = want.bf !== null;
    if (idle.length) {
      issues.push(`${rowLabel(r)}: everyone on the shift works every show — add ${idle.map(name).join(", ")} (Backup if the other groups are full).`);
    }
    for (const key of ROLE_KEYS) {
      const got = roles[key]?.length ?? 0;
      if (want[key] === null) {
        if (got) issues.push(`${rowLabel(r)}: ${ROLE_NAME[key]} should be “—”.`);
      } else if (key === "bf") {
        if (got !== size.bf) issues.push(`${rowLabel(r)}: ${ROLE_NAME[key]} needs ${size.bf} (has ${got}).`);
      } else if (got > want[key]! && key === "pass") {
        // (Everyone not in another group is listed as Backup, so Backup has no limit.)
        issues.push(`${rowLabel(r)}: ${ROLE_NAME[key]} takes at most ${want[key]} (has ${got}).`);
      } else if (key === "pass" && begin && got < want[key]! && idle.some((id) => !tl(id))) {
        // At a Beginning, Pass is smaller only when no associate on the shift is free for it.
        issues.push(
          `${rowLabel(r)}: ${ROLE_NAME[key]} needs ${want[key]} (has ${got}) while ${idle
            .filter((id) => !tl(id))
            .map(name)
            .join(", ")} is free.`,
        );
      }
      const ids = roles[key];
      for (const id of ids ?? []) {
        const shift = shifts[id];
        if (!shift) noShift.add(id);
        else if (!allowed.has(shift)) issues.push(`${rowLabel(r)}: ${name(id)} is on the ${shiftInfo(shift).label} shift, which does not work this slot.`);
        if (busy.has(id)) issues.push(`${rowLabel(r)}: ${name(id)} is in this slot on the other team's sheet too.`);
        if (key === "pass" && tl(id)) issues.push(`${rowLabel(r)}: ${name(id)} is a TL and cannot do Pass.`);
        if (before?.[key]?.includes(id)) issues.push(`${rowLabel(r)}: ${name(id)} had ${ROLE_NAME[key]} here yesterday too.`);
      }
    }
  });
  if (noShift.size) issues.push(`No shift set for: ${[...noShift].map(name).join(", ")} (the admin sets shifts on the Duty Roster).`);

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
      if (tl(id)) issues.push(`${c}: ${name(id)} is a TL; counters go to CREs.`);
      if (!table.has(id)) issues.push(`${c}: ${name(id)} is not in the Lobby.`);
      if (counterHolders(previous, c).includes(id)) issues.push(`${c}: ${name(id)} had it yesterday.`);
    });
    if (holders[0].length === 1 && holders[1].length === 1 && holders[0][0] === holders[1][0]) {
      issues.push(`The two counters must go to different people.`);
    }
  }
  return [...new Set(issues)];
}
