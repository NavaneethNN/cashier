/**
 * Staff IDs: 4 digits, given out counting up from 1001. Pure (client-safe), so it is
 * unit-tested and shared by the Add staff form and the server.
 */

const FIRST = 1001;
const LAST = 9999;

/**
 * The next `count` free Staff IDs: counting up after the highest ID in use (from 1001),
 * then from 1001 again, skipping every ID in `taken`. Fewer when the range is full.
 */
export function nextStaffIds(taken: Iterable<string>, count: number): string[] {
  const used = new Set(taken);
  const numbers = [...used].map(Number).filter((n) => Number.isInteger(n) && n >= FIRST && n <= LAST);
  const start = numbers.length ? Math.max(...numbers) + 1 : FIRST;
  const out: string[] = [];
  for (let i = 0; i <= LAST - FIRST && out.length < count; i++) {
    const n = FIRST + ((start - FIRST + i) % (LAST - FIRST + 1));
    const id = String(n);
    if (!used.has(id)) {
      used.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * Staff IDs of a list of new staff that cannot be used: already given to someone
 * (`taken`) or repeated in the list (the second and later uses). Index → message.
 */
export function staffIdClashes(ids: string[], taken: Set<string>): Map<number, string> {
  const out = new Map<number, string>();
  const seen = new Set<string>();
  ids.forEach((id, i) => {
    if (taken.has(id)) out.set(i, "Already in use");
    else if (seen.has(id)) out.set(i, "Used twice in this list");
    seen.add(id);
  });
  return out;
}
