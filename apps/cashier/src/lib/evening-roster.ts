import { allowedCountShifts } from "@/lib/count-shift";

/**
 * Sections whose Evening closing nobody on the day's roster can do.
 *
 * Counting follows the roster: a person counts only the sections their team is in that day
 * (permanent Kitchen staff with nothing set are in the Kitchen). The Evening closing is for an
 * Evening shift, or someone on a team with no shift set; a Morning or Mid shift fills the
 * morning closing only. So a section whose team has none of those has nobody who can open its
 * Evening closing: a closer who is not on the roster signs in to "nothing to count".
 * The dashboard warns about it while there is still time to fix the roster.
 *
 * Pure (client-safe) and unit-tested.
 */
export type RosterSection = { id: string; name: string };

export function sectionsWithoutEveningCloser<T extends RosterSection>(
  /** Sections that must close the Evening shift (active, with products to count). */
  required: readonly T[],
  /** Who is in each section today (week off left out), as getSectionPeople returns it. */
  people: ReadonlyMap<string, readonly string[]>,
  /** Each person's roster shift type today (`worksAs`); missing = no shift set. */
  worksAs: (userId: string) => string | null | undefined,
  /** Sections whose Evening closing is already submitted (no warning needed). */
  eveningDone: ReadonlySet<string> = new Set(),
): T[] {
  return required.filter((s) => {
    if (eveningDone.has(s.id)) return false;
    return !(people.get(s.id) ?? []).some((userId) => allowedCountShifts(worksAs(userId)).includes("EVENING"));
  });
}

const listNames = (names: string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The dashboard line: "Nobody on today's roster can do the Evening closing for Lobby and Kitchen." */
export function noEveningCloserText(sections: readonly RosterSection[]): string {
  return `Nobody on today's roster can do the Evening closing for ${listNames(sections.map((s) => s.name))}.`;
}
