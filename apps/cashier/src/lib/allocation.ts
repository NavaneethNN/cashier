/**
 * Daily duty sheets — one per team (Lobby, Gold) per day, each a small
 * document edited on a board by the admin and that team's TLs (client-safe;
 * also validated on the server).
 *
 *  teams   — section → people (e.g. "LOUNGE: Sarvesh, Lavanya")
 *  grid    — the team's show/slot table: rows × roles, each cell a list of
 *            people, or null when not used ("—"); each row says which shifts
 *            work it and how many each role needs
 *  posts   — places without stock counting (e.g. "BOX OFFICE: Banu")
 *  duties  — extra duties ("BMS & Viben - Jithendira")
 *  available / leave — availability marked by the TL for that day (auto allocation needs it)
 *
 * Whoever appears in a section's team or in its grid may count that section.
 * The Lobby sheet also covers the Lounge; the Gold sheet covers the Box Office.
 * The Kitchen is not on the sheets: the admin keeps its staff for every day.
 */
import { isShift, type Shift, SHIFT_IDS } from "./shifts";
import { type Access, can } from "./permissions";

export type GridRole = { id: string; label: string };
export type GridRow = {
  id: string;
  label: string;
  cells: Record<string, string[] | null>;
  /** Shifts that work this slot (missing: any shift). */
  shifts?: Shift[];
  /** People wanted per role id (missing: the standard size for the slot). */
  size?: Record<string, number>;
};
export type Duty = { id: string; label: string; userIds: string[] };
/** A place without stock counting, e.g. the Box Office. */
export type Post = { id: string; label: string; userIds: string[] };

export type AllocationData = {
  v: 1;
  teams: Record<string, string[]>;
  grid: { sectionId: string | null; roles: GridRole[]; rows: GridRow[] };
  duties: Duty[];
  posts?: Post[];
  available?: string[];
  leave?: string[];
};

export type StaffMember = { id: string; code: string; fullName: string; role: "TL" | "ASSOCIATE" };
export type SectionRef = { id: string; slug: string; name: string; countsStock?: boolean };

export const MAX_ROWS = 20;
export const MAX_ROLES = 6;
export const MAX_DUTIES = 12;
export const MAX_POSTS = 4;
export const MAX_SIZE = 9;
export const LABEL_MAX = 60;

const id = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2));

/* ---------------- teams and sheets ---------------- */

export type SheetKind = "lobby" | "gold";
export const SHEET_KINDS: SheetKind[] = ["lobby", "gold"];
export const BOX_OFFICE: Omit<Post, "userIds"> = { id: "box-office", label: "Box Office" };

const bySlug = (sections: SectionRef[], slug: string) => sections.find((s) => s.slug === slug) ?? sections.find((s) => s.name.toLowerCase().includes(slug));
export const findLobby = (sections: SectionRef[]) => bySlug(sections, "lobby");
export const findGold = (sections: SectionRef[]) => bySlug(sections, "gold");
export const findLounge = (sections: SectionRef[]) => bySlug(sections, "lounge");

/** The teams (and so the daily sheets) that exist: Lobby, then Gold. */
export function teamSections(sections: SectionRef[]): { kind: SheetKind; section: SectionRef }[] {
  const out: { kind: SheetKind; section: SectionRef }[] = [];
  const lobby = findLobby(sections);
  const gold = findGold(sections);
  if (lobby) out.push({ kind: "lobby", section: lobby });
  if (gold && gold.id !== lobby?.id) out.push({ kind: "gold", section: gold });
  return out;
}

export function sheetKindOf(sheetId: string, sections: SectionRef[]): SheetKind | null {
  return teamSections(sections).find((t) => t.section.id === sheetId)?.kind ?? null;
}

/**
 * Sections the admin staffs for every day instead of the daily sheets: every
 * counting section other than the teams (Lobby, Gold) and the Lounge, i.e. the
 * Kitchen (never a cash-only section such as the Box Office). Its people (section_staff) count it every day except their week off,
 * until the admin changes the list; TLs do not allocate it.
 */
export function fixedSections(sections: SectionRef[]): SectionRef[] {
  const teams = new Set(teamSections(sections).map((t) => t.section.id));
  const lounge = findLounge(sections);
  return sections.filter((s) => !teams.has(s.id) && s.id !== lounge?.id && s.countsStock !== false);
}

/**
 * The sections a person may count on a day, by id: a fixed section (the Kitchen)
 * when the admin keeps them in it and the day is not their week off; any other
 * section when the day's sheets place them there (Kitchen places left on older
 * sheets no longer count).
 */
export function countableSectionIds(sections: (SectionRef & { onSheet: boolean; fixedMember: boolean })[], weekOff: boolean): Set<string> {
  const fixed = new Set(fixedSections(sections).map((s) => s.id));
  return new Set(sections.filter((s) => (fixed.has(s.id) ? s.fixedMember && !weekOff : s.onSheet)).map((s) => s.id));
}

/**
 * Sections a sheet's people may be placed in, besides its own table: the
 * Lobby sheet has the Lounge. (The Kitchen is not on the daily sheets: see fixedSections.)
 */
export function sheetSideSections(kind: SheetKind, sections: SectionRef[]): SectionRef[] {
  const teams = new Set(teamSections(sections).map((t) => t.section.id));
  const lounge = findLounge(sections);
  return kind === "lobby" && lounge && !teams.has(lounge.id) ? [lounge] : [];
}

/** All sections a sheet writes teams for: its own and its side sections. */
export function sheetSectionIds(sheetId: string, kind: SheetKind, sections: SectionRef[]): string[] {
  return [sheetId, ...sheetSideSections(kind, sections).map((s) => s.id)];
}

/* ---------------- the standard show table ---------------- */

type StandardRow = { label: string; withBf: boolean; shifts: Shift[]; size: { bf?: number; pass: number; backup: number } };
/**
 * Shows of the day and which shifts see them:
 *  Morning 9–6: Morning show, Noon show, Special show beginning and interval (3 intervals);
 *  Mid 12–9: Noon show, Special show, Evening show interval;
 *  Evening 5–3: Special show finishing, Evening show, Night show (2 intervals).
 */
export const STANDARD_ROWS: StandardRow[] = [
  { label: "Morning Show – Beginning", withBf: true, shifts: ["MORNING"], size: { bf: 1, pass: 1, backup: 1 } },
  { label: "Morning Show – Interval", withBf: false, shifts: ["MORNING"], size: { pass: 2, backup: 1 } },
  { label: "Noon Show – Beginning & Finishing", withBf: true, shifts: ["MORNING", "MID"], size: { bf: 2, pass: 2, backup: 1 } },
  { label: "Noon Show – Interval", withBf: false, shifts: ["MORNING", "MID"], size: { pass: 3, backup: 2 } },
  { label: "Special Show – Beginning", withBf: true, shifts: ["MORNING", "MID"], size: { bf: 2, pass: 2, backup: 1 } },
  { label: "Special Show – Interval", withBf: false, shifts: ["MORNING", "MID"], size: { pass: 3, backup: 2 } },
  { label: "Special Show – Finishing", withBf: true, shifts: ["MID", "EVENING"], size: { bf: 2, pass: 0, backup: 1 } },
  { label: "Evening Show – Beginning", withBf: true, shifts: ["EVENING"], size: { bf: 2, pass: 2, backup: 1 } },
  { label: "Evening Show – Interval", withBf: false, shifts: ["MID", "EVENING"], size: { pass: 3, backup: 2 } },
  { label: "Night Show – Beginning", withBf: true, shifts: ["EVENING"], size: { bf: 2, pass: 2, backup: 1 } },
  { label: "Night Show – Interval", withBf: false, shifts: ["EVENING"], size: { pass: 3, backup: 2 } },
];

const normLabel = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const standardRow = (label: string) => STANDARD_ROWS.find((r) => normLabel(r.label) === normLabel(label));

/** Shifts that work a row: as set on the row, else the standard row's, else any. */
export function rowShifts(row: GridRow): Shift[] {
  return row.shifts ?? standardRow(row.label)?.shifts ?? SHIFT_IDS;
}

/** People wanted per role key in a row (null: role not used in this row). */
export function rowSize(row: GridRow, roleIds: string[]): Record<string, number | null> {
  const std = standardRow(row.label)?.size as Record<string, number | undefined> | undefined;
  return Object.fromEntries(
    roleIds.map((id, i) => {
      if (row.cells[id] === null || row.cells[id] === undefined) return [id, null];
      const key = ["bf", "pass", "backup"][i] ?? id;
      const fallback = key === "bf" ? 2 : key === "pass" ? 2 : 1;
      return [id, row.size?.[id] ?? std?.[id] ?? std?.[key] ?? fallback];
    }),
  );
}

/** The standard layout of a team's sheet. Lobby: Lounge, counters. Gold: Box Office. */
export function defaultAllocation(sections: SectionRef[], kind: SheetKind = "lobby"): AllocationData {
  const team = teamSections(sections).find((t) => t.kind === kind)?.section ?? sections[0] ?? null;
  const roles: GridRole[] = [
    { id: "bf", label: "Beginning & Finishing" },
    { id: "pass", label: "Pass" },
    { id: "backup", label: "Backup" },
  ];
  const teamIds = team ? sheetSectionIds(team.id, kind, sections) : [];
  return {
    v: 1,
    teams: Object.fromEntries(teamIds.map((id) => [id, []])),
    grid: {
      sectionId: team?.id ?? null,
      roles,
      rows: STANDARD_ROWS.map((r) => ({
        id: id(),
        label: r.label,
        cells: { bf: r.withBf ? [] : null, pass: r.size.pass ? [] : null, backup: [] },
        shifts: [...r.shifts],
        size: { ...(r.withBf ? { bf: r.size.bf! } : {}), ...(r.size.pass ? { pass: r.size.pass } : {}), backup: r.size.backup },
      })),
    },
    duties:
      kind === "lobby"
        ? [
            { id: id(), label: "BMS & Viben", userIds: [] },
            { id: id(), label: "Swiggy / Zomato", userIds: [] },
          ]
        : [],
    posts: kind === "gold" ? [{ ...BOX_OFFICE, userIds: [] }] : [],
  };
}

/** A new day's board from an earlier one: same layout and people (fresh row ids not needed). */
export function copyAllocation(from: AllocationData): AllocationData {
  return structuredClone(from);
}

/* ---------------- zones (drop targets) ---------------- */

export type ZoneId = `team:${string}` | `cell:${string}:${string}` | `duty:${string}` | `post:${string}`;

export function getZone(data: AllocationData, zone: ZoneId): string[] | null {
  const [kind, a, b] = zone.split(":");
  if (kind === "team") return data.teams[a] ?? [];
  if (kind === "duty") return data.duties.find((d) => d.id === a)?.userIds ?? null;
  if (kind === "post") return data.posts?.find((p) => p.id === a)?.userIds ?? null;
  const row = data.grid.rows.find((r) => r.id === a);
  return row ? (row.cells[b] ?? null) : null;
}

export function setZone(data: AllocationData, zone: ZoneId, ids: string[]): AllocationData {
  const [kind, a, b] = zone.split(":");
  if (kind === "team") return { ...data, teams: { ...data.teams, [a]: ids } };
  if (kind === "duty") return { ...data, duties: data.duties.map((d) => (d.id === a ? { ...d, userIds: ids } : d)) };
  if (kind === "post") return { ...data, posts: (data.posts ?? []).map((p) => (p.id === a ? { ...p, userIds: ids } : p)) };
  return {
    ...data,
    grid: {
      ...data.grid,
      rows: data.grid.rows.map((r) => (r.id === a ? { ...r, cells: { ...r.cells, [b]: ids } } : r)),
    },
  };
}

/** Adds (or with `toggle`, removes) a person in a zone. Unused ("—") cells are left alone. */
export function addToZone(data: AllocationData, zone: ZoneId, userId: string, toggle = false): AllocationData {
  const current = getZone(data, zone);
  if (current === null) return data;
  if (current.includes(userId))
    return toggle
      ? setZone(
          data,
          zone,
          current.filter((u) => u !== userId),
        )
      : data;
  return setZone(data, zone, [...current, userId]);
}

export function removeFromZone(data: AllocationData, zone: ZoneId, userId: string): AllocationData {
  const current = getZone(data, zone);
  return current
    ? setZone(
        data,
        zone,
        current.filter((u) => u !== userId),
      )
    : data;
}

/** Every zone a person is placed in (for counts and highlighting). */
export function zonesOf(data: AllocationData, userId: string): ZoneId[] {
  const out: ZoneId[] = [];
  for (const [sectionId, ids] of Object.entries(data.teams)) if (ids.includes(userId)) out.push(`team:${sectionId}`);
  for (const row of data.grid.rows) {
    for (const [roleId, ids] of Object.entries(row.cells)) if (ids?.includes(userId)) out.push(`cell:${row.id}:${roleId}`);
  }
  for (const d of data.duties) if (d.userIds.includes(userId)) out.push(`duty:${d.id}`);
  for (const p of data.posts ?? []) if (p.userIds.includes(userId)) out.push(`post:${p.id}`);
  return out;
}

/** Section → people who may count it (team ∪ grid for the grid's section). */
export function countersBySection(data: AllocationData): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (sectionId: string, userId: string) => {
    if (!map.has(sectionId)) map.set(sectionId, new Set());
    map.get(sectionId)!.add(userId);
  };
  for (const [sectionId, ids] of Object.entries(data.teams)) for (const u of ids) add(sectionId, u);
  if (data.grid.sectionId) {
    for (const row of data.grid.rows) for (const ids of Object.values(row.cells)) for (const u of ids ?? []) add(data.grid.sectionId, u);
  }
  return map;
}

/** A person's slots, posts and extra duties in words, for their home screen (sections are listed separately). */
export function dutiesOf(data: AllocationData, userId: string, sheetName?: string): string[] {
  const out: string[] = [];
  data.grid.rows.forEach((row, i) => {
    const roles = data.grid.roles.filter((r) => row.cells[r.id]?.includes(userId)).map((r) => r.label);
    if (roles.length) out.push(`${sheetName ? `${sheetName} ` : ""}${i + 1}. ${row.label} — ${roles.join(", ")}`);
  });
  for (const p of data.posts ?? []) if (p.userIds.includes(userId)) out.push(p.label);
  for (const d of data.duties) if (d.userIds.includes(userId)) out.push(d.label);
  return out;
}

/** Everyone placed anywhere on a sheet. */
export function placedPeople(data: AllocationData): Set<string> {
  const set = new Set<string>();
  for (const ids of Object.values(data.teams)) ids.forEach((id) => set.add(id));
  for (const row of data.grid.rows) for (const ids of Object.values(row.cells)) for (const id of ids ?? []) set.add(id);
  for (const d of data.duties) d.userIds.forEach((id) => set.add(id));
  for (const p of data.posts ?? []) p.userIds.forEach((id) => set.add(id));
  return set;
}

/* ---------------- validation (server) ---------------- */

const label = (v: unknown, fallback: string) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, LABEL_MAX) : "") || fallback;
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64;

/**
 * Rebuilds an allocation from untrusted input: unknown people and sections
 * are dropped, labels trimmed, sizes capped, duplicates removed.
 */
export function sanitizeAllocation(raw: unknown, staffIds: Set<string>, sectionIds: Set<string>): AllocationData {
  const input = (raw && typeof raw === "object" ? raw : {}) as Partial<AllocationData>;
  const people = (v: unknown) => [...new Set(Array.isArray(v) ? v.filter((u): u is string => isStr(u) && staffIds.has(u)) : [])];

  const teams: Record<string, string[]> = {};
  for (const sid of sectionIds) teams[sid] = people(input.teams && typeof input.teams === "object" ? input.teams[sid] : []);

  const g = (input.grid ?? {}) as Partial<AllocationData["grid"]>;
  const roles: GridRole[] = (Array.isArray(g.roles) ? g.roles : [])
    .filter((r) => r && isStr(r.id))
    .slice(0, MAX_ROLES)
    .map((r) => ({ id: r.id, label: label(r.label, "Role") }));
  const rows: GridRow[] = (Array.isArray(g.rows) ? g.rows : [])
    .filter((r) => r && isStr(r.id))
    .slice(0, MAX_ROWS)
    .map((r) => {
      const shifts = Array.isArray(r.shifts) ? SHIFT_IDS.filter((s) => r.shifts!.some((x) => isShift(x) && x === s)) : undefined;
      const size =
        r.size && typeof r.size === "object"
          ? Object.fromEntries(
              roles
                .map((role) => [role.id, (r.size as Record<string, unknown>)[role.id]] as const)
                .filter((e): e is readonly [string, number] => Number.isInteger(e[1]) && (e[1] as number) >= 0 && (e[1] as number) <= MAX_SIZE),
            )
          : undefined;
      return {
        id: r.id,
        label: label(r.label, "Slot"),
        cells: Object.fromEntries(
          roles.map((role) => {
            const cell = r.cells && typeof r.cells === "object" ? r.cells[role.id] : [];
            return [role.id, cell === null ? null : people(cell)];
          }),
        ),
        ...(shifts && shifts.length ? { shifts } : {}),
        ...(size ? { size } : {}),
      };
    });
  const duties: Duty[] = (Array.isArray(input.duties) ? input.duties : [])
    .filter((d) => d && isStr(d.id))
    .slice(0, MAX_DUTIES)
    .map((d) => ({ id: d.id, label: label(d.label, "Duty"), userIds: people(d.userIds) }));
  const posts: Post[] = (Array.isArray(input.posts) ? input.posts : [])
    .filter((p) => p && isStr(p.id))
    .slice(0, MAX_POSTS)
    .map((p) => ({ id: p.id, label: label(p.label, "Post"), userIds: people(p.userIds) }));

  return {
    v: 1,
    teams,
    grid: { sectionId: g.sectionId && sectionIds.has(g.sectionId) ? g.sectionId : null, roles, rows },
    duties,
    posts,
    available: people(input.available),
    leave: people(input.leave).filter((id) => !people(input.available).includes(id)),
  };
}

/* ---------------------------------------------------------------- */
/* Which slots a TL may fill (by their shift)                        */
/* ---------------------------------------------------------------- */

/**
 * Slots a person may fill on a sheet: "ALL" (Edit on the Duty Roster, and a Mid shift TL),
 * the slots worked by one shift (a Morning TL: up to the Special Show
 * Interval; an Evening TL: from the Special Show Finishing), or "NONE"
 * (a TL without a shift that day).
 */
export type RowScope = "ALL" | "NONE" | "MORNING" | "EVENING";

export function rowScopeFor(access: Access, shift: string | undefined): RowScope {
  if (can(access, "roster", "EDIT") || shift === "MID") return "ALL";
  return shift === "MORNING" || shift === "EVENING" ? shift : "NONE";
}

export function canFillRow(row: GridRow, scope: RowScope): boolean {
  if (scope === "ALL") return true;
  if (scope === "NONE") return false;
  return rowShifts(row).includes(scope);
}

/** Who fills the slots this scope cannot (for messages). */
export const OTHER_FILLERS: Record<"MORNING" | "EVENING" | "NONE", string> = {
  MORNING: "the Mid or Evening shift TL",
  EVENING: "the Mid or Morning shift TL",
  NONE: "a TL on shift that day",
};

const rowLayout = (r: GridRow) => JSON.stringify([r.id, r.label, r.shifts ?? null, r.size ?? null]);
const rowCells = (r: GridRow) => JSON.stringify(Object.entries(r.cells).sort(([a], [b]) => a.localeCompare(b)));

/**
 * Why `after` is not a change this scope may make to `before` (null: it may).
 * Outside its slots nothing may change; only "ALL" may change the layout.
 * With no saved sheet yet, the slots outside the scope must be empty.
 */
export function rowScopeViolation(before: AllocationData | null, after: AllocationData, scope: RowScope): string | null {
  if (scope === "ALL") return null;
  const who = OTHER_FILLERS[scope];
  if (!before) {
    const filled = after.grid.rows.find((r) => !canFillRow(r, scope) && Object.values(r.cells).some((ids) => ids && ids.length));
    return filled ? `“${filled.label}” is filled by ${who}.` : null;
  }
  const sameLayout =
    JSON.stringify(before.grid.roles) === JSON.stringify(after.grid.roles) &&
    before.grid.rows.length === after.grid.rows.length &&
    before.grid.rows.every((r, i) => rowLayout(r) === rowLayout(after.grid.rows[i]));
  if (!sameLayout) return "Only the admin or a Mid shift TL can change the slots and columns.";
  const changed = before.grid.rows.find((r, i) => !canFillRow(r, scope) && rowCells(r) !== rowCells(after.grid.rows[i]));
  return changed ? `“${changed.label}” is filled by ${who}.` : null;
}

/** The sheet with the slots outside a scope taken from `base` (or emptied). */
export function keepRowsOutside(next: AllocationData, base: AllocationData | null, scope: RowScope): AllocationData {
  if (scope === "ALL") return next;
  const kept = new Map((base?.grid.rows ?? []).map((r) => [r.id, r]));
  return {
    ...next,
    grid: {
      ...next.grid,
      rows: next.grid.rows.map((r) => {
        if (canFillRow(r, scope)) return r;
        const old = kept.get(r.id);
        return { ...r, cells: old ? old.cells : Object.fromEntries(Object.entries(r.cells).map(([k, v]) => [k, v === null ? null : []])) };
      }),
    },
  };
}
