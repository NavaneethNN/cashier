/** How the guest menu is laid out on the page: the filters, the sort, the quick picks and the budget chip. Pure, so tests can run it. */
import type { GuestMenu, GuestMenuItem } from "@kg/qr/orders";
import { KINDS, kindOf } from "./menu";

export type Only = "all" | "veg" | "nonveg";
export type Sort = "menu" | "low" | "high";
type Category = GuestMenu[number];

export const SORTS: { key: Sort; label: string }[] = [
  { key: "menu", label: "Recommended" },
  { key: "low", label: "Price: low to high" },
  { key: "high", label: "Price: high to low" },
];

/** A round price that some items are under, but not all: the "Under ₹…" chip. Null when no such price helps. */
export function budgetLine(items: GuestMenuItem[]): number | null {
  const prices = items.filter((i) => i.isAvailable).map((i) => i.pricePaise);
  if (prices.length < 6) return null;
  for (const rupees of [100, 150, 200, 250, 300, 400, 500]) {
    const under = prices.filter((p) => p <= rupees * 100).length;
    if (under >= prices.length / 4 && under < prices.length) return rupees * 100;
  }
  return null;
}

/**
 * The rail of quick picks: the first item that can be ordered from each category (one with a photo first, when
 * a category has one), then more of them when there are few categories. The office's own order says what is first.
 */
export function topPicks(menu: GuestMenu, most = 8): { item: GuestMenuItem; category: string }[] {
  const lists = menu.map((c) =>
    c.items
      .filter((i) => i.isAvailable)
      .sort((a, b) => Number(!a.photoId) - Number(!b.photoId))
      .map((item) => ({ item, category: c.name })),
  );
  const picks = lists.flatMap((list) => list.slice(0, 1));
  for (const list of lists) for (const p of list.slice(1)) if (picks.length < most) picks.push(p);
  return picks.slice(0, most);
}

/**
 * The menu as the filters leave it: veg or non-veg only, under the budget line (`under`, when the chip is on),
 * sold-out items last, then the office's order or by price. Categories left empty are dropped.
 */
export function shownMenu(menu: GuestMenu, { only, budget, under, sort }: { only: Only; budget: boolean; under: number | null; sort: Sort }): GuestMenu {
  return menu
    .map((c) => {
      const items = c.items.filter((i) => (only === "all" || i.isVeg === (only === "veg")) && (!budget || !under || i.pricePaise <= under));
      // Sold-out items go last; the office's order otherwise, or by price when asked.
      const ordered = [...items].sort(
        (a, b) =>
          Number(!a.isAvailable) - Number(!b.isAvailable) || (sort === "menu" ? 0 : sort === "low" ? a.pricePaise - b.pricePaise : b.pricePaise - a.pricePaise),
      );
      return { ...c, items: ordered };
    })
    .filter((c) => c.items.length > 0);
}

/** "Pick for me" helps only when more than one kind of thing (food, drinks, …) can be ordered. */
export const canPickFrom = (menu: GuestMenu) => KINDS.filter((k) => menu.some((c) => kindOf(c.name) === k && c.items.some((i) => i.isAvailable))).length > 1;

/** A category's photo: one of an item that can be ordered first. Null when none has one. */
export const photoOf = (c: Category) => c.items.find((i) => i.photoId && i.isAvailable)?.photoId ?? c.items.find((i) => i.photoId)?.photoId ?? null;
/** The lowest price in a category, for "From ₹…". */
export const fromPrice = (c: Category) => Math.min(...c.items.map((i) => i.pricePaise));
