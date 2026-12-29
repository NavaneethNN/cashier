/** Finding things on the guest menu: the search, words to start one with, and a pick for guests who can't decide. */
import type { GuestMenu, GuestMenuItem, GuestSize } from "@kg/qr/orders";

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const singular = (word: string) => word.toLowerCase().replace(/s$/, "");

/** What guests call things, and the word the menu may have for it. */
const ALSO: Record<string, string[]> = {
  cola: ["coke"],
  coca: ["coke"],
  pepsi: ["coke"],
  chips: ["fries"],
  fry: ["fries"],
  juice: ["orange", "maaza"],
  mocktail: ["mojito", "lagoon"],
  mocktails: ["mojito", "lagoon"],
  kapi: ["coffee", "kaapi"],
  sweet: ["dessert", "ice"],
  sweets: ["dessert", "ice"],
};

/** How many letters have to change (or swap places) to turn one word into the other. */
function slipsBetween(a: string, b: string): number {
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, n) => n);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j]!, before[j - 2]! + 1);
    }
    before = row;
    row = next;
  }
  return row[b.length]!;
}

/** The start of `word` is what was typed, give or take slips of the finger: none in 3 letters, one from 4, at most two from 7. */
function nearly(typed: string, word: string, most: number) {
  const slips = Math.min(most, typed.length >= 7 ? 2 : typed.length >= 4 ? 1 : 0);
  for (let n = typed.length - slips; slips > 0 && n <= typed.length + slips; n++) if (slipsBetween(typed, word.slice(0, n)) <= slips) return true;
  return false;
}

export type Found = { item: GuestMenuItem; category: string };

/**
 * Items for what was typed, best first: every word has to be in the item's name, its category, sizes or
 * description. When nothing has them all, words one slip away count too ("piza", "cofee"), then two.
 */
export function searchMenu(menu: GuestMenu, query: string): Found[] {
  const typed = words(query);
  if (typed.length === 0) return [];
  const together = typed.join("");
  const all = menu.flatMap((c) =>
    c.items.map((item) => ({
      item,
      category: c.name,
      name: words(item.name),
      around: [...words(c.name), ...words(item.description ?? ""), ...item.sizes.flatMap((s) => words(s.name))],
    })),
  );
  type Row = (typeof all)[number];
  const rank = (row: Row, w: string, slips: number) => {
    if (row.name.includes(w)) return 0;
    if (row.name.some((x) => x.startsWith(w))) return 1;
    if (ALSO[w]?.some((also) => [...row.name, ...row.around].some((x) => x.startsWith(also)))) return 2;
    if (w.length > 2 && row.name.some((x) => x.includes(w))) return 3;
    if (row.around.some((x) => x.startsWith(w))) return 4;
    return row.name.some((x) => nearly(w, x, slips)) ? 5 : row.around.some((x) => nearly(w, x, slips)) ? 6 : Infinity;
  };
  for (const slips of [0, 1, 2]) {
    const found = all
      .map((row) => {
        const sum = typed.reduce((n, w) => n + rank(row, w, slips), 0);
        // Written as one word, or in two: "icecream", "corn dog".
        const joined = together.length > 3 && `${row.name.join("")} ${words(row.category).join("")}`.includes(together);
        return { row, at: Math.min(sum, joined ? 3 : Infinity) + (row.item.isAvailable ? 0 : 100) };
      })
      .filter((r) => r.at < Infinity)
      .sort((a, b) => a.at - b.at)
      .map(({ row }) => ({ item: row.item, category: row.category }));
    if (found.length > 0) return found;
  }
  return [];
}

/**
 * Words to start a search with: what several items are ("Pizza", "Fries", "Puff"), read from the end of their
 * names. Words that a category already says are left out.
 */
export function cravings(menu: GuestMenu, most = 10): string[] {
  const said = new Set(menu.flatMap((c) => words(c.name).map(singular)));
  const count = new Map<string, { word: string; n: number }>();
  for (const item of menu.flatMap((c) => c.items)) {
    const word = item.name.match(/[\p{L}\p{M}]{3,}(?=[^\p{L}\p{M}\p{N}]*$)/u)?.[0];
    if (!word || said.has(singular(word))) continue;
    const seen = count.get(singular(word));
    count.set(singular(word), { word: seen?.word ?? word, n: (seen?.n ?? 0) + 1 });
  }
  return [...count.values()]
    .filter((c) => c.n > 1)
    .sort((a, b) => b.n - a.n)
    .slice(0, most)
    .map((c) => c.word);
}

export const KINDS = ["eat", "drink", "sweet"] as const;
export type Kind = (typeof KINDS)[number];

/** Something to eat, to drink or sweet, by the category's name. */
export function kindOf(category: string): Kind {
  if (/dessert|sweet|ice.?cream|cake|kulfi/i.test(category)) return "sweet";
  if (/drink|beverage|juice|coffee|\btea\b|shake|mocktail|soda|water/i.test(category)) return "drink";
  return "eat";
}

export type Pick = { item: GuestMenuItem; size: GuestSize | null };

/** Any item of a kind that can be ordered now: a category first, then an item in it, so a long category doesn't come up more often. */
export function pickOne(menu: GuestMenu, kind: Kind, except?: string, random: () => number = Math.random): Pick | null {
  const any = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const items = any(
    menu
      .filter((c) => kindOf(c.name) === kind)
      .map((c) => c.items.filter((i) => i.isAvailable && i.id !== except))
      .filter((list) => list.length > 0),
  );
  const picked = items && any(items);
  return picked ? { item: picked, size: picked.sizes[0] ?? null } : null;
}
