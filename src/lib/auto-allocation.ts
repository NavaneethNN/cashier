/**
 * Rule-based daily duty allocation (client-safe, pure).
 *
 * The TL first marks who is available for the day, then chooses the members
 * of each area — Lobby, Gold and Lounge (`suggestAreas` can pre-fill this from
 * yesterday by the Lounge rotation rules). `autoAllocate` then fills the Lobby
 * strictly by the rules:
 *  - six slots with fixed group sizes (B&F | Pass | Backup):
 *       1. Morning Show – Beginning              1 | 1 | 1
 *       2. Morning Interval                      — | 2 | 1
 *       3. Noon Show – Beginning & Finishing     2 | 2 | 1
 *       4. Noon Show – Interval                  — | 3 | 2
 *       5. Special Show – Beginning & Finishing  = slot 3 (same people)
 *       6. Special Show – Interval               = slot 4 (same people)
 *    with fewer people Pass shrinks first, then Backup; B&F never shrinks;
 *  - TLs never do Pass; nobody has the same role in the same slot as on the
 *    previous day (when that is impossible, as few repeats as possible);
 *  - "BMS & Viben" and "Swiggy / Zomato" go to two different Lobby associates,
 *    each different from yesterday's holder.
 * Results are deterministic: the same choices on the same date give the same
 * sheet. `checkRules` lists rule breaks on any sheet, including hand edits.
 */
import { type AllocationData, defaultAllocation, type SectionRef, type StaffMember } from "./allocation";

export type RoleKey = "bf" | "pass" | "backup";
export const ROLE_KEYS: RoleKey[] = ["bf", "pass", "backup"];
export const COUNTERS = ["BMS & Viben", "Swiggy / Zomato"] as const;

type Size = { bf: number | null; pass: number; backup: number };
/** Group sizes of slots 1–4 (slot 5 = 3, slot 6 = 4). */
const BASE_SIZES: Size[] = [
  { bf: 1, pass: 1, backup: 1 },
  { bf: null, pass: 2, backup: 1 },
  { bf: 2, pass: 2, backup: 1 },
  { bf: null, pass: 3, backup: 2 },
];
/** Sheet row → base slot. */
const BASE_OF_ROW = [0, 1, 2, 3, 2, 3];
/** Base slot → sheet rows that use it. */
const ROWS_OF_BASE = [[0], [1], [2, 4], [3, 5]];
const ROLE_NAME: Record<RoleKey, string> = { bf: "Beginning & Finishing", pass: "Pass", backup: "Backup" };

/** Group sizes for `n` Lobby people: Pass shrinks first, then Backup; B&F never. */
export function slotSizes(n: number): Size[] {
  return BASE_SIZES.map(({ bf, pass, backup }) => {
    let total = (bf ?? 0) + pass + backup;
    while (total > n && pass > 0) {
      pass--;
      total--;
    }
    while (total > n && backup > 0) {
      backup--;
      total--;
    }
    return { bf, pass, backup };
  });
}

/* ---------------------------------------------------------------- */
/* Reading a sheet                                                   */
/* ---------------------------------------------------------------- */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function findLounge(sections: SectionRef[]): SectionRef | undefined {
  return sections.find((s) => s.slug === "lounge") ?? sections.find((s) => /lounge/i.test(s.name));
}

function lobbyIdOf(data: AllocationData, sections: SectionRef[]): string | null {
  return data.grid.sectionId ?? sections.find((s) => s.slug === "lobby")?.id ?? null;
}

/** The role key of a column: by id ("bf", "pass", "backup"), else by position. */
function roleKey(data: AllocationData, roleId: string): RoleKey | null {
  if ((ROLE_KEYS as string[]).includes(roleId)) return roleId as RoleKey;
  const i = data.grid.roles.findIndex((r) => r.id === roleId);
  return ROLE_KEYS[i] ?? null;
}

/** People in a sheet row by role key. */
function rowRoles(data: AllocationData, rowIndex: number): Record<RoleKey, string[] | null> {
  const out: Record<RoleKey, string[] | null> = { bf: null, pass: null, backup: null };
  const row = data.grid.rows[rowIndex];
  if (!row) return out;
  for (const [roleId, ids] of Object.entries(row.cells)) {
    const key = roleKey(data, roleId);
    if (key) out[key] = ids;
  }
  return out;
}

function gridPeople(data: AllocationData): Set<string> {
  const set = new Set<string>();
  for (const row of data.grid.rows) for (const ids of Object.values(row.cells)) for (const id of ids ?? []) set.add(id);
  return set;
}

function lobbyPeople(data: AllocationData, lobbyId: string | null): Set<string> {
  const set = gridPeople(data);
  if (lobbyId) for (const id of data.teams[lobbyId] ?? []) set.add(id);
  return set;
}

function counterHolders(data: AllocationData | null, counter: string): string[] {
  return data?.duties.find((d) => norm(d.label) === norm(counter))?.userIds ?? [];
}

/* ---------------------------------------------------------------- */
/* Auto allocation                                                   */
/* ---------------------------------------------------------------- */

/** Who works where on a day: chosen by the TL (or suggested, then confirmed). */
export type Areas = {
  lobby: string[];
  gold: string[];
  lounge: string[];
  /** Other sections (e.g. Kitchen) by section id. */
  other?: Record<string, string[]>;
};

export type AutoInput = {
  /** The board as it is now: other sections (e.g. Kitchen), other duties and slot names are kept. */
  current: AllocationData;
  /** Active staff. */
  staff: StaffMember[];
  /** Availability marked by the TL for this date. */
  available: string[];
  leave: string[];
  /** Members chosen for each area. */
  areas: Areas;
  /** The previous day's sheet (or the latest earlier one). */
  previous: AllocationData | null;
  /** Earlier sheets, newest first (including `previous`), to share the counters fairly. */
  history: AllocationData[];
  sections: SectionRef[];
  /** Fixed per date, so the same choices always give the same sheet. */
  seed: string;
};

export type AutoResult = { ok: true; data: AllocationData } | { ok: false; errors: string[] };

export function findGold(sections: SectionRef[]): SectionRef | undefined {
  return sections.find((s) => s.slug === "gold") ?? sections.find((s) => /gold/i.test(s.name));
}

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

type Assign = Record<RoleKey, number[]>;
/** Search limits: small teams are searched exhaustively; big ones are narrowed to stay fast on phones. */
const limits = (people: number) =>
  people <= 6 ? { candidates: 1500, beam: 150 } : people <= 9 ? { candidates: 500, beam: 50 } : { candidates: 250, beam: 25 };

/** Days since a person was last in a set on earlier sheets (Infinity = never). */
function daysSince(history: AllocationData[], pick: (d: AllocationData) => string[], id: string): number {
  const i = history.findIndex((d) => pick(d).includes(id));
  return i === -1 ? Infinity : i;
}

type SlotPlan = {
  sizes: Size[];
  slotIds: Record<RoleKey, string[]>[];
  load: Map<string, number>;
  /** Person-rows with yesterday's role repeated (only when unavoidable). */
  repeats: number;
};

/**
 * Fills the four distinct slots for the Lobby people. Hard: group sizes and
 * no TL on Pass. Repeating yesterday's role in a slot costs far more than any
 * evenness gain, so it only happens when no sheet avoids it.
 */
function solveSlots(lobby: StaffMember[], previous: AllocationData | null, random: () => number): SlotPlan {
  const sizes = slotSizes(lobby.length);
  const { candidates: MAX_CANDIDATES, beam: BEAM } = limits(lobby.length);
  const ids = lobby.map((s) => s.id);
  const isTL = lobby.map((s) => s.role === "TL");
  const weight = [1, 1, 2, 2]; // slots 3 and 4 are worked twice (slots 5 and 6)
  // repeatCost[base][role][i]: sheet rows where person i had this role in this slot yesterday.
  const repeatCost = BASE_SIZES.map((_, base) => {
    const cost: Record<RoleKey, number[]> = { bf: ids.map(() => 0), pass: ids.map(() => 0), backup: ids.map(() => 0) };
    if (previous) {
      for (const row of ROWS_OF_BASE[base]) {
        const roles = rowRoles(previous, row);
        for (const key of ROLE_KEYS) for (const id of roles[key] ?? []) if (ids.includes(id)) cost[key][ids.indexOf(id)] += 1;
      }
    }
    return cost;
  });

  type Candidate = Assign & { repeats: number };
  const candidates: Candidate[][] = sizes.map((size, base) => {
    const everyone = ids.map((_, i) => i);
    const out: Candidate[] = [];
    for (const bf of combinations(everyone, size.bf ?? 0)) {
      const rest1 = everyone.filter((i) => !bf.includes(i));
      for (const pass of combinations(rest1.filter((i) => !isTL[i]), size.pass)) {
        const rest2 = rest1.filter((i) => !pass.includes(i));
        for (const backup of combinations(rest2, size.backup)) {
          const c = repeatCost[base];
          const repeats =
            bf.reduce((t, i) => t + c.bf[i], 0) + pass.reduce((t, i) => t + c.pass[i], 0) + backup.reduce((t, i) => t + c.backup[i], 0);
          out.push({ bf, pass, backup, repeats });
        }
      }
    }
    // Keep the least-repeating candidates when there are very many.
    return shuffle(out, random)
      .sort((a, b) => a.repeats - b.repeats)
      .slice(0, MAX_CANDIDATES);
  });

  if (candidates.some((c) => c.length === 0)) return { sizes, slotIds: [], load: new Map(), repeats: Infinity };

  type State = { picks: (Candidate | null)[]; load: number[]; roles: number[][]; repeats: number; score: number };
  const scoreOf = (load: number[], roles: number[][], repeats: number) =>
    repeats * 10_000 +
    load.reduce((t, l) => t + l * l, 0) +
    roles.reduce((t, r) => t + r.reduce((u, c) => u + (c * (c - 1)) / 2, 0), 0) * 0.6;
  let beam: State[] = [{ picks: [null, null, null, null], load: ids.map(() => 0), roles: ids.map(() => [0, 0, 0]), repeats: 0, score: 0 }];
  for (const base of [2, 3, 0, 1]) {
    const next: State[] = [];
    for (const state of beam) {
      for (const c of candidates[base]) {
        const load = [...state.load];
        const roles = state.roles.map((r) => [...r]);
        ROLE_KEYS.forEach((key, k) =>
          c[key].forEach((i) => {
            load[i] += weight[base];
            roles[i][k] += 1;
          }),
        );
        const picks = [...state.picks];
        picks[base] = c;
        const repeats = state.repeats + c.repeats;
        next.push({ picks, load, roles, repeats, score: scoreOf(load, roles, repeats) + random() * 0.3 });
      }
    }
    beam = next.sort((a, b) => a.score - b.score).slice(0, BEAM);
  }
  const best = beam[0];
  return {
    sizes,
    slotIds: (best.picks as Candidate[]).map((a) => ({
      bf: a.bf.map((i) => ids[i]),
      pass: a.pass.map((i) => ids[i]),
      backup: a.backup.map((i) => ids[i]),
    })),
    load: new Map(ids.map((id, i) => [id, best.load[i]])),
    repeats: best.repeats,
  };
}

/**
 * Suggests areas from the rules (the TL confirms or changes them):
 * Gold keeps yesterday's available Gold members; the Lounge gets one TL —
 * the TL who was in the Lobby yesterday (TLs swap) — and one person who was
 * in the Lobby yesterday (nobody stays in the Lounge two days running),
 * picked to leave the fewest unavoidable repeats in the Lobby, then by who
 * has waited longest; everyone else goes to the Lobby.
 */
export function suggestAreas(input: Omit<AutoInput, "areas" | "current"> & { current?: AllocationData }): Areas {
  const { staff, previous, history, sections } = input;
  const random = rng(input.seed);
  const available = new Set(input.available);
  const people = staff.filter((s) => available.has(s.id)).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const lounge = findLounge(sections);
  const gold = findGold(sections);
  const prevLounge = new Set(lounge ? (previous?.teams[lounge.id] ?? []) : []);
  const prevGold = new Set(gold ? (previous?.teams[gold.id] ?? []) : []);
  const prevLobby = previous ? lobbyPeople(previous, lobbyIdOf(previous, sections)) : new Set<string>();
  const loungeDays = (id: string) => (lounge ? daysSince(history, (d) => d.teams[lounge.id] ?? [], id) : Infinity);

  const goldIds = people.filter((s) => prevGold.has(s.id)).map((s) => s.id);
  const rest = people.filter((s) => !prevGold.has(s.id));
  const tls = rest.filter((s) => s.role === "TL");
  const others = rest.filter((s) => s.role !== "TL");
  if (!lounge || tls.length === 0) return { lobby: rest.map((s) => s.id), gold: goldIds, lounge: [] };

  const tlRank = (t: StaffMember) => (prevLounge.has(t.id) ? 0 : 4) + (prevLobby.has(t.id) ? 2 : 0) + Math.min(loungeDays(t.id), 30) / 100;
  const loungeTL = [...tls].sort((a, b) => tlRank(b) - tlRank(a))[0];
  const lobbyBase = rest.filter((s) => s !== loungeTL);
  const pool = others.filter((s) => !prevLounge.has(s.id));
  if (pool.length === 0) return { lobby: lobbyBase.map((s) => s.id), gold: goldIds, lounge: [loungeTL.id] };

  const preference = (s: StaffMember) => (prevLobby.has(s.id) ? 100 : 0) + Math.min(loungeDays(s.id), 60);
  const options = pool
    .sort((a, b) => preference(b) - preference(a))
    .slice(0, 4)
    .map((partner) => ({ partner, plan: solveSlots(lobbyBase.filter((s) => s !== partner), previous, random) }));
  const partner = [...options].sort((a, b) => a.plan.repeats - b.plan.repeats)[0].partner;
  return {
    lobby: lobbyBase.filter((s) => s !== partner).map((s) => s.id),
    gold: goldIds,
    lounge: [loungeTL.id, partner.id],
  };
}

export function autoAllocate(input: AutoInput): AutoResult {
  const { current, staff, previous, history, sections, areas } = input;
  const random = rng(input.seed);
  const errors: string[] = [];
  const lounge = findLounge(sections);
  const gold = findGold(sections);
  const lobbyId = lobbyIdOf(current, sections);
  if (!lobbyId) return { ok: false, errors: ["There is no Lobby section."] };

  const available = new Set(input.available);
  const leave = new Set(input.leave);
  const unmarked = staff.filter((s) => !available.has(s.id) && !leave.has(s.id));
  if (unmarked.length) errors.push(`Mark availability first for: ${unmarked.map((s) => s.fullName).join(", ")}.`);
  const chosen = [...areas.lobby, ...areas.gold, ...areas.lounge, ...Object.values(areas.other ?? {}).flat()];
  const unassigned = staff.filter((s) => available.has(s.id) && !chosen.includes(s.id));
  if (unassigned.length) errors.push(`Choose an area for: ${unassigned.map((s) => s.fullName).join(", ")}.`);
  if (chosen.some((id) => leave.has(id))) errors.push("Someone marked not available is in an area.");
  if (new Set(chosen).size !== chosen.length) errors.push("Each member can be in one area only.");
  if (areas.gold.length && !gold) errors.push("There is no Gold section.");
  if (areas.lounge.length && !lounge) errors.push("There is no Lounge section.");

  const lobby = staff.filter((s) => areas.lobby.includes(s.id)).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const lobbyAssociates = lobby.filter((s) => s.role !== "TL");
  if (lobby.length < 2) errors.push("The Lobby needs at least 2 members (Beginning & Finishing needs 2).");
  else if (lobbyAssociates.length < 2) errors.push("The Lobby needs at least 2 associates for the BMS & Viben and Swiggy / Zomato counters.");
  if (errors.length) return { ok: false, errors };

  /* ---- Lobby slots ---- */
  const plan = solveSlots(lobby, previous, random);
  if (!Number.isFinite(plan.repeats)) {
    return { ok: false, errors: ["Too many TLs in the Lobby: TLs cannot do Pass, so the Pass places cannot be filled. Move a TL to another area."] };
  }
  const { sizes, slotIds, load } = plan;
  const ids = lobby.map((s) => s.id);

  /* ---- Counters ---- */
  const counterDays = (c: string, id: string) => daysSince(history, (d) => counterHolders(d, c), id);
  let pair: [string, string] | null = null;
  let bestValue = -Infinity;
  for (const x of lobbyAssociates) {
    if (counterHolders(previous, COUNTERS[0]).includes(x.id)) continue;
    for (const y of lobbyAssociates) {
      if (y === x || counterHolders(previous, COUNTERS[1]).includes(y.id)) continue;
      const value =
        Math.min(counterDays(COUNTERS[0], x.id), 30) +
        Math.min(counterDays(COUNTERS[1], y.id), 30) -
        ((load.get(x.id) ?? 0) + (load.get(y.id) ?? 0)) * 0.1 +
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

  /* ---- Build the sheet ---- */
  const standard = defaultAllocation(sections).grid;
  const keepRows = current.grid.rows.length === standard.rows.length;
  const keepRoles = ROLE_KEYS.every((k) => current.grid.roles.some((r) => r.id === k)) && current.grid.roles.length === 3;
  const placedInGrid = new Set(slotIds.flatMap((s) => [...s.bf, ...s.pass, ...s.backup]));
  const inArea = new Set(chosen);
  // Other zones (e.g. Kitchen) keep their people, minus anyone not available or now in an area.
  const keep = (list: string[]) => list.filter((id) => !leave.has(id) && !inArea.has(id));

  const teams: Record<string, string[]> = Object.fromEntries(Object.entries(current.teams).map(([sid, list]) => [sid, keep(list)]));
  teams[lobbyId] = ids.filter((id) => !placedInGrid.has(id));
  if (gold) teams[gold.id] = [...areas.gold];
  if (lounge) teams[lounge.id] = [...areas.lounge];
  for (const [sid, list] of Object.entries(areas.other ?? {})) if (sid in teams || sections.some((x) => x.id === sid)) teams[sid] = [...list];

  const data: AllocationData = {
    ...current,
    teams,
    grid: {
      sectionId: lobbyId,
      roles: keepRoles ? current.grid.roles : standard.roles,
      rows: standard.rows.map((row, r) => {
        const slot = slotIds[BASE_OF_ROW[r]];
        const size = sizes[BASE_OF_ROW[r]];
        return {
          id: keepRows ? current.grid.rows[r].id : row.id,
          label: keepRows ? current.grid.rows[r].label : row.label,
          cells: { bf: size.bf === null ? null : slot.bf, pass: slot.pass, backup: slot.backup },
        };
      }),
    },
    duties: (() => {
      const duties = current.duties.map((d) => ({ ...d, userIds: d.userIds.filter((id) => !leave.has(id)) }));
      COUNTERS.forEach((label, i) => {
        const at = duties.findIndex((d) => norm(d.label) === norm(label));
        if (at === -1) duties.push({ id: crypto.randomUUID(), label, userIds: [pair![i]] });
        else duties[at] = { ...duties[at], userIds: [pair![i]] };
      });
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

export function checkRules(
  data: AllocationData,
  previous: AllocationData | null,
  staff: StaffMember[],
  sections: SectionRef[],
): string[] {
  const issues: string[] = [];
  const people = new Map(staff.map((s) => [s.id, s]));
  const name = (id: string) => people.get(id)?.fullName ?? "Someone";
  const tl = (id: string) => people.get(id)?.role === "TL";
  const lounge = findLounge(sections);
  const lobbyId = lobbyIdOf(data, sections);
  const leave = new Set(data.leave ?? []);
  const loungeIds = lounge ? (data.teams[lounge.id] ?? []) : [];
  const lobby = lobbyPeople(data, lobbyId);
  const rowLabel = (r: number) => `${r + 1}. ${data.grid.rows[r]?.label ?? ""}`;

  // Everyone present is placed; nobody on leave is.
  const placed = new Set<string>();
  for (const ids of Object.values(data.teams)) ids.forEach((id) => placed.add(id));
  gridPeople(data).forEach((id) => placed.add(id));
  for (const d of data.duties) d.userIds.forEach((id) => placed.add(id));
  const available = new Set(data.available ?? []);
  for (const id of leave) if (placed.has(id)) issues.push(`${name(id)} is marked not available but has a duty.`);
  const unmarked = staff.filter((s) => !available.has(s.id) && !leave.has(s.id));
  if (unmarked.length) issues.push(`Availability not marked: ${unmarked.map((s) => s.fullName).join(", ")}.`);
  for (const s of staff) if (available.has(s.id) && !placed.has(s.id)) issues.push(`${s.fullName} is available but not placed.`);

  // Split.
  if (lounge) {
    const loungeTLs = loungeIds.filter(tl);
    if (loungeTLs.length !== 1) issues.push(`The Lounge needs exactly one TL (has ${loungeTLs.length}).`);
    if (loungeIds.length !== 2) issues.push(`The Lounge needs 2 people, a TL and one other (has ${loungeIds.length}).`);
    for (const id of loungeIds) if (lobby.has(id)) issues.push(`${name(id)} is in both the Lounge and the Lobby.`);
    if (previous) {
      for (const id of loungeIds) if ((previous.teams[lounge.id] ?? []).includes(id)) issues.push(`${name(id)} was in the Lounge yesterday and must be in the Lobby today.`);
    }
  }
  const lobbyTLs = [...lobby].filter(tl);
  if (lobbyTLs.length !== 1) issues.push(`The Lobby needs exactly one TL (has ${lobbyTLs.length}).`);

  // Slots: sizes, TLs, slot 5 = 3 and 6 = 4, rotation.
  const sizes = slotSizes(lobby.size);
  data.grid.rows.slice(0, 6).forEach((_, r) => {
    const roles = rowRoles(data, r);
    const size = sizes[BASE_OF_ROW[r]];
    for (const key of ROLE_KEYS) {
      const want = key === "bf" ? size.bf : size[key];
      const got = roles[key];
      if (want === null) {
        if (got && got.length) issues.push(`${rowLabel(r)}: ${ROLE_NAME[key]} should be “—”.`);
      } else if ((got?.length ?? 0) !== want) {
        issues.push(`${rowLabel(r)}: ${ROLE_NAME[key]} needs ${want} (has ${got?.length ?? 0}).`);
      }
      for (const id of got ?? []) {
        if (key === "pass" && tl(id)) issues.push(`${rowLabel(r)}: ${name(id)} is a TL and cannot do Pass.`);
        if (previous && rowRoles(previous, r)[key]?.includes(id)) {
          issues.push(`${rowLabel(r)}: ${name(id)} had ${ROLE_NAME[key]} here yesterday too.`);
        }
      }
    }
  });
  for (const [a, b] of [[2, 4], [3, 5]]) {
    if (!data.grid.rows[b]) continue;
    const same = ROLE_KEYS.every((k) => {
      const x = [...(rowRoles(data, a)[k] ?? [])].sort().join();
      const y = [...(rowRoles(data, b)[k] ?? [])].sort().join();
      return x === y;
    });
    if (!same) issues.push(`${rowLabel(b)} should have the same people as slot ${a + 1}.`);
  }

  // Counters.
  const holders = COUNTERS.map((c) => counterHolders(data, c));
  COUNTERS.forEach((c, i) => {
    const ids = holders[i];
    if (ids.length !== 1) return void issues.push(`${c} needs exactly one person (has ${ids.length}).`);
    const id = ids[0];
    if (tl(id)) issues.push(`${c}: ${name(id)} is a TL; counters go to associates.`);
    if (!lobby.has(id)) issues.push(`${c}: ${name(id)} is not in the Lobby.`);
    if (counterHolders(previous, c).includes(id)) issues.push(`${c}: ${name(id)} had it yesterday.`);
  });
  if (holders[0].length === 1 && holders[1].length === 1 && holders[0][0] === holders[1][0]) {
    issues.push(`The two counters must go to different people.`);
  }
  return [...new Set(issues)];
}
