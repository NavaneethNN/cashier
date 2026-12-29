/**
 * The daily roster is where all allocation happens: for each day the admin
 * puts every person in a section (Lobby, Lounge, Gold, Box Office, Kitchen)
 * and on a shift, or on week off. The Box Office counts no stock: being on duty
 * there only lets the person declare cash & card. Who may count a section on a day comes straight
 * from it (pure helpers, shared by the server and the roster board).
 */
import { isIsoDate } from "@kg/core/dates";
import { WEEK_OFF } from "./shifts";

/**
 * From this business date on, the roster alone decides who counts which
 * section. Earlier days keep what the old duty sheets (and the Kitchen's
 * every-day list) gave, so counts already under way on those days are not cut off.
 */
export const ROSTER_ONLY_FROM = "2026-12-14";

export const rosterOnly = (businessDate: string) => businessDate >= ROSTER_ONLY_FROM;

/** The order sections are offered on the roster: Lobby and its Lounge together, then Gold and its Box Office, then the Kitchen. */
const ROSTER_SLUG_ORDER = ["lobby", "lounge", "gold", "box-office", "kitchen"];

/** Section chip colours on the roster and in the who-is-where table (by slug; others get grey). */
const SECTION_TONES: Record<string, { chip: string; on: string; dot: string; soft: string }> = {
  lobby: { chip: "text-sky-700", on: "border-sky-500 bg-sky-500 text-white", dot: "bg-sky-500", soft: "border-sky-200 bg-sky-50" },
  lounge: { chip: "text-violet-700", on: "border-violet-500 bg-violet-500 text-white", dot: "bg-violet-500", soft: "border-violet-200 bg-violet-50" },
  gold: { chip: "text-amber-700", on: "border-amber-500 bg-amber-500 text-white", dot: "bg-amber-500", soft: "border-amber-200 bg-amber-50" },
  kitchen: { chip: "text-emerald-700", on: "border-emerald-600 bg-emerald-600 text-white", dot: "bg-emerald-600", soft: "border-emerald-200 bg-emerald-50" },
  "box-office": {
    chip: "text-fuchsia-700",
    on: "border-fuchsia-600 bg-fuchsia-600 text-white",
    dot: "bg-fuchsia-600",
    soft: "border-fuchsia-200 bg-fuchsia-50",
  },
};
const GREY = { chip: "text-slate-700", on: "border-slate-600 bg-slate-600 text-white", dot: "bg-slate-500", soft: "border-slate-200 bg-slate-50" };
export const sectionTone = (slug: string) => SECTION_TONES[slug] ?? GREY;

/** Active sections in roster order (Lobby, Lounge, Gold, Box Office, Kitchen, then any other). */
export function rosterSections<T extends { slug: string; name: string; isActive?: boolean }>(sections: readonly T[]): T[] {
  const rank = (slug: string) => {
    const i = ROSTER_SLUG_ORDER.indexOf(slug);
    return i === -1 ? ROSTER_SLUG_ORDER.length : i;
  };
  return sections.filter((s) => s.isActive !== false).sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name));
}

/**
 * The rule of the roster: nobody is in two sections at the same time. Everyone,
 * TLs included, works in one section a day (one shift a day), so a tap switches
 * the section and tapping the chosen one clears it.
 */
export function nextSections(before: readonly string[], tapped: string): string[] {
  return before.length === 1 && before[0] === tapped ? [] : [tapped];
}

/* ------------------------------------------------------------------ */
/* Permanent Kitchen staff                                             */
/* ------------------------------------------------------------------ */

/** Sections whose people stay by default: someone put in the Kitchen is in the Kitchen every day. */
export const isPermanentSection = (slug: string) => slug === "kitchen";

/**
 * Someone's section(s) on a day. What the roster says for that day wins; with
 * nothing set (and not on week off), a permanent Kitchen person is in the Kitchen.
 */
export function effectiveSections(
  dayTeams: readonly string[] | undefined,
  weekOff: boolean,
  permanent: readonly string[] | undefined,
): { sections: string[]; byDefault: boolean } {
  if (dayTeams && dayTeams.length > 0) return { sections: [...dayTeams], byDefault: false };
  if (weekOff || !permanent || permanent.length === 0) return { sections: [], byDefault: false };
  return { sections: [...permanent], byDefault: true };
}

/* ------------------------------------------------------------------ */
/* Dates the roster can be planned for                                 */
/* ------------------------------------------------------------------ */

/** The roster can be changed from yesterday up to two months ahead. */
export const ROSTER_PAST_DAYS = 1;
export const ROSTER_FUTURE_DAYS = 62;
/** Longest range planned, copied or printed at once. */
export const MAX_RANGE_DAYS = 31;

const dayMs = 86_400_000;
const isoPlus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * dayMs).toISOString().slice(0, 10);

/** Every date from `from` to `to`, both included (empty when `to` is before `from`). */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length <= 400; d = isoPlus(d, 1)) out.push(d);
  return out;
}

/**
 * The day the One day view shows: the date asked for when it is a real date in
 * the window (yesterday to two months ahead), otherwise today. It opens on
 * today, so what the admin sees first is the roster staff are working to now.
 */
export function rosterDayDate(asked: string | undefined, today: string): string {
  if (!isIsoDate(asked)) return today;
  return asked < isoPlus(today, -ROSTER_PAST_DAYS) || asked > isoPlus(today, ROSTER_FUTURE_DAYS) ? today : asked;
}

/** "Mon" … "Sun" and "15 Dec" for a column heading. */
export function dayHeading(iso: string): { weekday: string; day: string } {
  const d = new Date(`${iso}T00:00:00Z`);
  return {
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()],
    day: `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}`,
  };
}

/** Monday of the week `iso` is in. */
export function weekStart(iso: string): string {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return isoPlus(iso, -((dow + 6) % 7));
}

/* ------------------------------------------------------------------ */
/* The plan: staff × dates                                             */
/* ------------------------------------------------------------------ */

/** One person on one day as the plan table shows it. */
export type PlanCell = {
  /** Section id, or null (none: week off, or not set). */
  section: string | null;
  /** Shift id, WEEK_OFF, or null (not set). */
  shift: string | null;
  /** The section is the person's permanent Kitchen, not set for this day. */
  byDefault: boolean;
};

export type PlanGroup<P> = { sectionId: string | null; people: P[] };

/**
 * Rows of the plan grouped by each person's main section over the dates (the
 * one they are in most often; ties go to the roster order), so the table reads
 * like a duty sheet: LOBBY, LOUNGE, GOLD, KITCHEN, then people with no section.
 * TLs first in each group, then by name.
 */
export function planGroups<P extends { id: string; fullName: string; role: "TL" | "ASSOCIATE" }>(
  people: readonly P[],
  sectionOrder: readonly string[],
  cells: Readonly<Record<string, readonly PlanCell[]>>,
): PlanGroup<P>[] {
  const main = new Map<string, string | null>();
  for (const p of people) {
    const count = new Map<string, number>();
    for (const c of cells[p.id] ?? []) if (c.section) count.set(c.section, (count.get(c.section) ?? 0) + 1);
    let best: string | null = null;
    for (const id of sectionOrder) if ((count.get(id) ?? 0) > (best ? count.get(best)! : 0)) best = id;
    main.set(p.id, best);
  }
  const byName = (a: P, b: P) => (a.role === b.role ? a.fullName.localeCompare(b.fullName) : a.role === "TL" ? -1 : 1);
  const groups: PlanGroup<P>[] = [...sectionOrder, null].map((sectionId) => ({
    sectionId,
    people: people.filter((p) => main.get(p.id) === sectionId).sort(byName),
  }));
  return groups.filter((g) => g.people.length > 0);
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
