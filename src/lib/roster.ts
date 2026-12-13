/**
 * The daily roster is where all allocation happens: for each day the admin
 * puts every person in a section (Lobby, Lounge, Gold, Kitchen) and on a
 * shift, or on week off. Who may count a section on a day comes straight
 * from it (pure helpers, shared by the server and the roster board).
 */
import { WEEK_OFF } from "./shifts";

/**
 * From this business date on, the roster alone decides who counts which
 * section. Earlier days keep what the old duty sheets (and the Kitchen's
 * every-day list) gave, so counts already under way on those days are not cut off.
 */
export const ROSTER_ONLY_FROM = "2026-12-14";

export const rosterOnly = (businessDate: string) => businessDate >= ROSTER_ONLY_FROM;

/** The order sections are offered on the roster: Lobby and its Lounge together, then Gold, then the Kitchen. */
const ROSTER_SLUG_ORDER = ["lobby", "lounge", "gold", "kitchen"];

/** Section chip colours on the roster and in the who-is-where table (by slug; others get grey). */
export const SECTION_TONES: Record<string, { chip: string; on: string; dot: string; soft: string }> = {
  lobby: { chip: "text-sky-700", on: "border-sky-500 bg-sky-500 text-white", dot: "bg-sky-500", soft: "border-sky-200 bg-sky-50" },
  lounge: { chip: "text-violet-700", on: "border-violet-500 bg-violet-500 text-white", dot: "bg-violet-500", soft: "border-violet-200 bg-violet-50" },
  gold: { chip: "text-amber-700", on: "border-amber-500 bg-amber-500 text-white", dot: "bg-amber-500", soft: "border-amber-200 bg-amber-50" },
  kitchen: { chip: "text-emerald-700", on: "border-emerald-600 bg-emerald-600 text-white", dot: "bg-emerald-600", soft: "border-emerald-200 bg-emerald-50" },
};
const GREY = { chip: "text-slate-700", on: "border-slate-600 bg-slate-600 text-white", dot: "bg-slate-500", soft: "border-slate-200 bg-slate-50" };
export const sectionTone = (slug: string) => SECTION_TONES[slug] ?? GREY;

/** Active sections in roster order (Lobby, Lounge, Gold, Kitchen, then any other). */
export function rosterSections<T extends { slug: string; name: string; isActive?: boolean }>(sections: readonly T[]): T[] {
  const rank = (slug: string) => {
    const i = ROSTER_SLUG_ORDER.indexOf(slug);
    return i === -1 ? ROSTER_SLUG_ORDER.length : i;
  };
  return sections.filter((s) => s.isActive !== false).sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name));
}

/**
 * The sections someone's tap leaves them in. Associates work in one section
 * (a tap switches; tapping the chosen one clears it); a TL may lead more than
 * one, e.g. Lobby and Gold as a common TL (a tap toggles).
 */
export function nextSections(role: "TL" | "ASSOCIATE", before: readonly string[], tapped: string): string[] {
  const on = before.includes(tapped);
  if (role === "TL") return on ? before.filter((t) => t !== tapped) : [...before, tapped];
  return on ? [] : [tapped];
}

/** May this person count this section today? Only when the roster places them there and it is not their week off. */
export const canCountOnRoster = (onRoster: boolean, weekOff: boolean) => onRoster && !weekOff;

export type RosterPerson = { id: string; fullName: string; code: string; role: "TL" | "ASSOCIATE" };
/** A shift as the who-is-where table needs it. */
export type RosterShift = { id: string; name: string; shortName: string };

export type WhoWhere = {
  /** One row per section: people per shift (in the shifts' order), and those with no shift yet. */
  rows: { sectionId: string; byShift: Record<string, RosterPerson[]>; noShift: RosterPerson[]; total: number }[];
  /** On a shift (not week off) but in no section: nobody can see them in a section, and they count nothing. */
  noSection: RosterPerson[];
  weekOff: RosterPerson[];
  /** Nothing set at all. */
  notSet: RosterPerson[];
  /** Per shift: how many people work it, all sections together. */
  shiftTotals: Record<string, number>;
};

/**
 * The who-is-where table beside the roster: every section × every shift with
 * the people in it. A TL in two sections is listed in both. Names are sorted
 * TLs first, then by name.
 */
export function whoWhere(
  people: readonly RosterPerson[],
  sectionIds: readonly string[],
  shifts: readonly RosterShift[],
  sectionsOf: Readonly<Record<string, readonly string[] | undefined>>,
  shiftOf: Readonly<Record<string, string | undefined>>,
): WhoWhere {
  const sorted = [...people].sort((a, b) => (a.role === b.role ? a.fullName.localeCompare(b.fullName) : a.role === "TL" ? -1 : 1));
  const known = new Set(shifts.map((s) => s.id));
  const rows = sectionIds.map((sectionId) => ({
    sectionId,
    byShift: Object.fromEntries(shifts.map((s) => [s.id, [] as RosterPerson[]])),
    noShift: [] as RosterPerson[],
    total: 0,
  }));
  const rowOf = new Map(rows.map((r) => [r.sectionId, r]));
  const out: WhoWhere = { rows, noSection: [], weekOff: [], notSet: [], shiftTotals: Object.fromEntries(shifts.map((s) => [s.id, 0])) };
  for (const p of sorted) {
    const shift = shiftOf[p.id];
    if (shift === WEEK_OFF) {
      out.weekOff.push(p);
      continue;
    }
    const mine = (sectionsOf[p.id] ?? []).map((id) => rowOf.get(id)).filter((r) => r !== undefined);
    if (shift && known.has(shift)) out.shiftTotals[shift] += 1;
    if (mine.length === 0) {
      (shift ? out.noSection : out.notSet).push(p);
      continue;
    }
    for (const row of mine) {
      if (shift && known.has(shift)) row.byShift[shift].push(p);
      else row.noShift.push(p);
      row.total += 1;
    }
  }
  return out;
}

/** Names that more than one person has (so the roster shows their Staff ID beside them). */
export function sharedNames(people: readonly { fullName: string }[]): Set<string> {
  const seen = new Map<string, number>();
  for (const p of people) {
    const key = p.fullName.trim().toLowerCase();
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
}

/** A person's name as the roster shows it: with their Staff ID when someone else has the same name. */
export function displayName(p: { fullName: string; code: string }, shared: ReadonlySet<string>): string {
  return shared.has(p.fullName.trim().toLowerCase()) ? `${p.fullName} (${p.code})` : p.fullName;
}
