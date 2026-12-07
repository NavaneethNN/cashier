/**
 * Daily duty allocation — a small document edited on a board by admin and
 * TLs (client-safe; also validated on the server).
 *
 *  teams   — section → people (e.g. "LOUNGE: Sarvesh, Lavanya")
 *  grid    — the show/slot table of one section (the lobby): rows × roles,
 *            each cell a list of people, or null when not used ("—")
 *  duties  — extra duties ("BMS & Viben - Jithendira")
 *  available / leave — availability marked by the TL for that day (auto allocation needs it)
 *
 * Whoever appears in a section's team or in its grid may count that section.
 */

export type GridRole = { id: string; label: string };
export type GridRow = { id: string; label: string; cells: Record<string, string[] | null> };
export type Duty = { id: string; label: string; userIds: string[] };

export type AllocationData = {
  v: 1;
  teams: Record<string, string[]>;
  grid: { sectionId: string | null; roles: GridRole[]; rows: GridRow[] };
  duties: Duty[];
  available?: string[];
  leave?: string[];
};

export type StaffMember = { id: string; code: string; fullName: string; role: "TL" | "ASSOCIATE" };
export type SectionRef = { id: string; slug: string; name: string };

export const MAX_ROWS = 20;
export const MAX_ROLES = 6;
export const MAX_DUTIES = 12;
export const LABEL_MAX = 60;

const id = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2));

/** The layout of the sample sheet: lobby show/slot grid and two extra duties. */
export function defaultAllocation(sections: SectionRef[]): AllocationData {
  const lobby = sections.find((s) => s.slug === "lobby") ?? sections[0] ?? null;
  const roles: GridRole[] = [
    { id: "bf", label: "Beginning & Finishing" },
    { id: "pass", label: "Pass" },
    { id: "backup", label: "Backup" },
  ];
  const row = (label: string, withBf: boolean): GridRow => ({
    id: id(),
    label,
    cells: { bf: withBf ? [] : null, pass: [], backup: [] },
  });
  return {
    v: 1,
    teams: Object.fromEntries(sections.map((s) => [s.id, []])),
    grid: {
      sectionId: lobby?.id ?? null,
      roles,
      rows: [
        row("Morning Show – Beginning", true),
        row("Morning Interval", false),
        row("Noon Show – Beginning & Finishing", true),
        row("Noon Show – Interval", false),
        row("Special Show – Beginning & Finishing", true),
        row("Special Show – Interval", false),
      ],
    },
    duties: [
      { id: id(), label: "BMS & Viben", userIds: [] },
      { id: id(), label: "Swiggy / Zomato", userIds: [] },
    ],
  };
}

/** A new day's board from an earlier one: same layout and people (fresh row ids not needed). */
export function copyAllocation(from: AllocationData): AllocationData {
  return structuredClone(from);
}

/* ---------------- zones (drop targets) ---------------- */

export type ZoneId = `team:${string}` | `cell:${string}:${string}` | `duty:${string}`;

export function getZone(data: AllocationData, zone: ZoneId): string[] | null {
  const [kind, a, b] = zone.split(":");
  if (kind === "team") return data.teams[a] ?? [];
  if (kind === "duty") return data.duties.find((d) => d.id === a)?.userIds ?? null;
  const row = data.grid.rows.find((r) => r.id === a);
  return row ? (row.cells[b] ?? null) : null;
}

export function setZone(data: AllocationData, zone: ZoneId, ids: string[]): AllocationData {
  const [kind, a, b] = zone.split(":");
  if (kind === "team") return { ...data, teams: { ...data.teams, [a]: ids } };
  if (kind === "duty") return { ...data, duties: data.duties.map((d) => (d.id === a ? { ...d, userIds: ids } : d)) };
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
  if (current.includes(userId)) return toggle ? setZone(data, zone, current.filter((u) => u !== userId)) : data;
  return setZone(data, zone, [...current, userId]);
}

export function removeFromZone(data: AllocationData, zone: ZoneId, userId: string): AllocationData {
  const current = getZone(data, zone);
  return current ? setZone(data, zone, current.filter((u) => u !== userId)) : data;
}

/** Every zone a person is placed in (for counts and highlighting). */
export function zonesOf(data: AllocationData, userId: string): ZoneId[] {
  const out: ZoneId[] = [];
  for (const [sectionId, ids] of Object.entries(data.teams)) if (ids.includes(userId)) out.push(`team:${sectionId}`);
  for (const row of data.grid.rows) {
    for (const [roleId, ids] of Object.entries(row.cells)) if (ids?.includes(userId)) out.push(`cell:${row.id}:${roleId}`);
  }
  for (const d of data.duties) if (d.userIds.includes(userId)) out.push(`duty:${d.id}`);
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

/** A person's slots and extra duties in words, for their home screen (sections are listed separately). */
export function dutiesOf(data: AllocationData, userId: string): string[] {
  const out: string[] = [];
  data.grid.rows.forEach((row, i) => {
    const roles = data.grid.roles.filter((r) => row.cells[r.id]?.includes(userId)).map((r) => r.label);
    if (roles.length) out.push(`${i + 1}. ${row.label} — ${roles.join(", ")}`);
  });
  for (const d of data.duties) if (d.userIds.includes(userId)) out.push(d.label);
  return out;
}

/* ---------------- validation (server) ---------------- */

const label = (v: unknown, fallback: string) =>
  (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, LABEL_MAX) : "") || fallback;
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
    .map((r) => ({
      id: r.id,
      label: label(r.label, "Slot"),
      cells: Object.fromEntries(
        roles.map((role) => {
          const cell = r.cells && typeof r.cells === "object" ? r.cells[role.id] : [];
          return [role.id, cell === null ? null : people(cell)];
        }),
      ),
    }));
  const duties: Duty[] = (Array.isArray(input.duties) ? input.duties : [])
    .filter((d) => d && isStr(d.id))
    .slice(0, MAX_DUTIES)
    .map((d) => ({ id: d.id, label: label(d.label, "Duty"), userIds: people(d.userIds) }));

  return {
    v: 1,
    teams,
    grid: { sectionId: g.sectionId && sectionIds.has(g.sectionId) ? g.sectionId : null, roles, rows },
    duties,
    available: people(input.available),
    leave: people(input.leave).filter((id) => !people(input.available).includes(id)),
  };
}
