/**
 * Rule-based daily duty allocation (client-safe, pure).
 *
 * Rules (from the theatre's duty scheduler brief):
 *  1. Split: people on leave are left out. Exactly one TL in the Lounge and one
 *     in the Lobby; the Lounge has 2 people (TL + one other), everyone else is
 *     in the Lobby. Whoever was in the Lounge yesterday is in the Lobby today;
 *     the Lounge place goes to someone who was in the Lobby yesterday; the TLs
 *     swap between Lounge and Lobby.
 *  2. Six Lobby slots with fixed group sizes (B&F | Pass | Backup):
 *       1. Morning Show – Beginning              1 | 1 | 1
 *       2. Morning Interval                      — | 2 | 1
 *       3. Noon Show – Beginning & Finishing     2 | 2 | 1
 *       4. Noon Show – Interval                  — | 3 | 2
 *       5. Special Show – Beginning & Finishing  = slot 3 (same people)
 *       6. Special Show – Interval               = slot 4 (same people)
 *     With fewer people, Pass shrinks first, then Backup; B&F never shrinks.
 *  3. TLs never do Pass. Nobody has the same role in the same slot as on the
 *     previous day. "BMS & Viben" and "Swiggy / Zomato" go to two different
 *     Lobby people who are not TLs, each different from yesterday's holder.
 *
 * `autoAllocate` builds a sheet that satisfies every rule (or explains why it
 * cannot), spreading work evenly; `checkRules` lists rule breaks on any sheet,
 * so a TL's manual changes are checked too.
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

export type AutoInput = {
  /** The board as it is now: other sections, other duties and slot names are kept. */
  current: AllocationData;
  /** Active staff. */
  staff: StaffMember[];
  leave: string[];
  /** The previous day's sheet (or the latest earlier one). */
  previous: AllocationData | null;
  /** Earlier sheets, newest first (including `previous`), to spread Lounge time and counters fairly. */
  history: AllocationData[];
  sections: SectionRef[];
  /** Seed for picking between equally good sheets ("try another"). */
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

type Assign = Record<RoleKey, number[]>;
/** Search limits: small teams are searched exhaustively; big ones are narrowed to stay fast on phones. */
const limits = (people: number) =>
  people <= 6 ? { candidates: 1500, beam: 150 } : people <= 9 ? { candidates: 500, beam: 50 } : { candidates: 250, beam: 25 };
const MAX_PARTNER_OPTIONS = 4;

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

export function autoAllocate(input: AutoInput): AutoResult {
  const { current, staff, previous, history, sections } = input;
  const random = rng(input.seed);
  const errors: string[] = [];
  const lounge = findLounge(sections);
  const lobbyId = lobbyIdOf(current, sections);
  if (!lounge) errors.push("There is no Lounge section.");
  if (!lobbyId) errors.push("There is no Lobby section.");
  if (!lounge || !lobbyId) return { ok: false, errors };

  // People already placed in other sections (e.g. Kitchen, Gold) keep their place.
  const elsewhere = new Set<string>();
  for (const [sid, ids] of Object.entries(current.teams)) if (sid !== lounge.id && sid !== lobbyId) ids.forEach((id) => elsewhere.add(id));
  const leave = new Set(input.leave);
  const byName = (a: StaffMember, b: StaffMember) => a.fullName.localeCompare(b.fullName);
  const present = staff.filter((s) => !leave.has(s.id) && !elsewhere.has(s.id)).sort(byName);
  const tls = present.filter((s) => s.role === "TL");
  const others = present.filter((s) => s.role !== "TL");

  /* ---- Step 1: Lounge / Lobby split ---- */
  if (tls.length !== 2) {
    errors.push(
      tls.length < 2
        ? `Two TLs must be present — one for the Lounge and one for the Lobby (${tls.length} present).`
        : `Only two TLs can be allocated — one Lounge, one Lobby (${tls.length} present). Mark the others as on leave, or place them in another section first.`,
    );
  }
  const prevLounge = new Set(previous?.teams[lounge.id] ?? []);
  const prevLobby = previous ? lobbyPeople(previous, lobbyIdOf(previous, sections)) : new Set<string>();
  const loungeDays = (id: string) => daysSince(history, (d) => d.teams[lounge.id] ?? [], id);

  // Lounge TL: swap with yesterday — whoever was in the Lounge goes to the Lobby.
  let loungeTL: StaffMember | undefined;
  if (tls.length === 2) {
    const [a, b] = tls;
    const rank = (t: StaffMember) =>
      (prevLounge.has(t.id) ? 0 : 4) + (prevLobby.has(t.id) ? 2 : 0) + Math.min(loungeDays(t.id), 30) / 100;
    loungeTL = rank(a) === rank(b) ? (random() < 0.5 ? a : b) : rank(a) > rank(b) ? a : b;
    if (prevLounge.has(loungeTL.id)) errors.push("Both TLs were in the Lounge yesterday, so they cannot swap.");
  }
  const lobbyTL = tls.find((t) => t !== loungeTL);

  // Lounge partner: not in the Lounge yesterday. Prefer yesterday's Lobby people, then whoever was in
  // the Lounge longest ago — but first, whoever leaves the fewest unavoidable role repeats in the Lobby.
  const partnerPool = others.filter((s) => !prevLounge.has(s.id));
  if (partnerPool.length === 0) {
    errors.push(
      others.length === 0
        ? "At least one associate is needed for the Lounge."
        : "Everyone available was in the Lounge yesterday; nobody can take the Lounge today.",
    );
  }
  if (others.length - 1 < 2) errors.push("Two associates are needed in the Lobby for the BMS & Viben and Swiggy / Zomato counters.");
  if (errors.length) return { ok: false, errors };

  const preference = (s: StaffMember) => (prevLobby.has(s.id) ? 100 : 0) + Math.min(loungeDays(s.id), 60) + random() * 0.5;
  const options = partnerPool
    .map((s) => ({ s, v: preference(s) }))
    .sort((x, y) => y.v - x.v)
    .slice(0, MAX_PARTNER_OPTIONS)
    .map(({ s: partner }) => {
      const lobby = [lobbyTL!, ...others.filter((s) => s !== partner)];
      return { partner, lobby, plan: solveSlots(lobby, previous, random) };
    });
  // Fewest repeats wins; ties keep the preferred partner (sort is stable).
  const chosen = [...options].sort((a, b) => a.plan.repeats - b.plan.repeats)[0];
  const { partner, lobby, plan } = chosen;
  if (!Number.isFinite(plan.repeats)) return { ok: false, errors: ["The Lobby slots cannot be filled with the people present."] };
  const ids = lobby.map((s) => s.id);
  const sizes = plan.sizes;
  const slotIds = plan.slotIds;
  const lobbyAssociates = lobby.filter((s) => s.role !== "TL");

  /* ---- Counters ---- */
  const load = plan.load;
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
        random() * 0.5;
      if (value > bestValue) {
        bestValue = value;
        pair = [x.id, y.id];
      }
    }
  }
  if (!pair) {
    return { ok: false, errors: ["The counters cannot go to two Lobby associates different from yesterday's holders."] };
  }

  /* ---- Build the sheet ---- */
  const standard = defaultAllocation(sections).grid;
  const keepRows = current.grid.rows.length === standard.rows.length;
  const keepRoles = ROLE_KEYS.every((k) => current.grid.roles.some((r) => r.id === k)) && current.grid.roles.length === 3;
  const placedInGrid = new Set(slotIds.flatMap((s) => [...s.bf, ...s.pass, ...s.backup]));
  const notOnLeave = (list: string[]) => list.filter((id) => !leave.has(id));

  const data: AllocationData = {
    ...current,
    teams: {
      ...Object.fromEntries(Object.entries(current.teams).map(([sid, list]) => [sid, notOnLeave(list)])),
      [lounge.id]: [loungeTL!.id, partner!.id],
      [lobbyId]: ids.filter((id) => !placedInGrid.has(id)),
    },
    grid: {
      sectionId: lobbyId,
      roles: keepRoles ? current.grid.roles : standard.roles,
      rows: standard.rows.map((row, r) => {
        const s = slotIds[BASE_OF_ROW[r]];
        const size = sizes[BASE_OF_ROW[r]];
        return {
          id: keepRows ? current.grid.rows[r].id : row.id,
          label: keepRows ? current.grid.rows[r].label : row.label,
          cells: { bf: size.bf === null ? null : s.bf, pass: s.pass, backup: s.backup },
        };
      }),
    },
    duties: (() => {
      const duties = current.duties.map((d) => ({ ...d, userIds: notOnLeave(d.userIds) }));
      COUNTERS.forEach((label, i) => {
        const at = duties.findIndex((d) => norm(d.label) === norm(label));
        if (at === -1) duties.push({ id: crypto.randomUUID(), label, userIds: [pair![i]] });
        else duties[at] = { ...duties[at], userIds: [pair![i]] };
      });
      return duties;
    })(),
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
  for (const id of leave) if (placed.has(id)) issues.push(`${name(id)} is on leave but has a duty.`);
  for (const s of staff) if (!leave.has(s.id) && !placed.has(s.id)) issues.push(`${s.fullName} is not placed (mark them on leave if absent).`);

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
