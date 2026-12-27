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

/** Auto-generated Staff IDs come from this block, which Vista does not use: Vista gives its own users other numbers (new staff get the next 6xxx), so an auto ID never takes a future Vista user ID. */
const AUTO_FIRST = 8001;
const AUTO_LAST = 8999;

/**
 * Staff IDs for people added without a Vista user ID: the lowest free IDs from 8001 to 8999,
 * then (only when that block is full) the next free ones anywhere, as nextStaffIds gives them.
 */
export function autoStaffIds(taken: Iterable<string>, count: number): string[] {
  const used = new Set(taken);
  const out: string[] = [];
  for (let n = AUTO_FIRST; n <= AUTO_LAST && out.length < count; n++) {
    const id = String(n);
    if (!used.has(id)) {
      used.add(id);
      out.push(id);
    }
  }
  if (out.length < count) out.push(...nextStaffIds(used, count - out.length));
  return out;
}

/**
 * A pasted line as Vista writes its users, "JOTHIMANI K (5017)" or "PRATHI G 6067 (6067)", or
 * "Name 5017": the name and the 4-digit Vista user ID (blank when the line has none).
 */
export function splitVistaUser(line: string): { fullName: string; username: string } {
  const text = line.replace(/\s+/g, " ").trim();
  const m = /^(.*?)\s*(?:\(\s*(\d{4})\s*\)|(?<![\d])(\d{4}))$/.exec(text);
  if (!m || !m[1].trim()) return { fullName: text, username: "" };
  const username = m[2] ?? m[3];
  // Vista repeats the number inside some names ("PRATHI G 6067 (6067)").
  const fullName = m[1].replace(new RegExp(`\\s*${username}$`), "").trim();
  return fullName ? { fullName, username } : { fullName: text, username: "" };
}
