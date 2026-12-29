/**
 * Upsell (pure, shared by the office, the server and the guest page).
 *
 * A rule (table `qr_upsells`, set up in Admin → Upsell) belongs to a strategy. The first one is
 * "upgrade": when a guest adds an item (or one size of it), the item the office picked shows right under
 * it, with Replace (swap it in the cart) or Add (put it in alongside). New strategies add a key to
 * `UPSELL_STRATEGIES`, a value to the table's check, their own `settings`, and their own way of
 * showing on the guest page; the rules list in the office takes them as they come.
 *
 * Prices are only shown here: the server prices every order from the menu, so nothing about a rule
 * can change what a guest pays.
 */
import { type CartLine, quantityOf, setQuantity } from "./cart";
import { QrInputError } from "./errors";
import { lineKey, MAX_QUANTITY } from "./pricing";

export const UPSELL_STRATEGIES = [
  {
    key: "upgrade",
    label: "Premium suggestion",
    hint: "When a guest adds an item, suggest a better one right under it, to swap or to add.",
  },
] as const;

export type UpsellStrategy = (typeof UPSELL_STRATEGIES)[number]["key"];
export const UPSELL_STRATEGY_KEYS: readonly UpsellStrategy[] = UPSELL_STRATEGIES.map((s) => s.key);

export const UPSELL_ACTIONS = ["replace", "add"] as const;
export type UpsellAction = (typeof UPSELL_ACTIONS)[number];

/** An item, or one size of it. A rule's source without a size matches every size of the item. */
export type UpsellLine = { itemId: string; sizeId: string | null };

/** A rule as the guest page gets it: only active ones, on items still on the menu. */
export type GuestUpsell = {
  id: string;
  strategy: UpsellStrategy;
  from: UpsellLine;
  to: UpsellLine;
  action: UpsellAction;
  /** The office's own words over the suggestion; null for the usual ones (`upsellHeadline`). */
  headline: string | null;
};

export const HEADLINE_MAX = 60;

/** The words over a suggestion when the office wrote none. */
export function upsellHeadline(u: Pick<GuestUpsell, "action" | "headline">): string {
  return u.headline?.trim() || (u.action === "replace" ? "Make it premium?" : "Goes great with it");
}

/** The cart line a rule's target puts in the cart. */
export const targetKey = (u: Pick<GuestUpsell, "to">) => lineKey(u.to);

const lineOfKey = (key: string): UpsellLine => {
  const [itemId, sizeId] = key.split("|");
  return { itemId: itemId!, sizeId: sizeId ?? null };
};

/**
 * The suggestion for what was just added (`addedKey`, a cart line key), or null. A rule for that exact
 * size wins over one for any size. Left out: rules the guest closed (`closed`), ones whose target can't
 * be ordered now (`orderable`: on the menu, not sold out) or is already in the cart, and Replace when
 * the line has gone from the cart.
 */
export function upsellFor(
  rules: readonly GuestUpsell[],
  addedKey: string,
  cart: readonly CartLine[],
  orderable: (key: string) => boolean,
  closed: ReadonlySet<string> = new Set(),
): GuestUpsell | null {
  const added = lineOfKey(addedKey);
  const matches = rules
    .filter((r) => r.strategy === "upgrade" && r.from.itemId === added.itemId && (r.from.sizeId === null || r.from.sizeId === added.sizeId))
    .sort((a, b) => Number(a.from.sizeId === null) - Number(b.from.sizeId === null));
  for (const r of matches) {
    const to = targetKey(r);
    if (to === addedKey || closed.has(r.id) || !orderable(to)) continue;
    if (cart.some((l) => lineKey(l) === to)) continue;
    if (!cart.some((l) => lineKey(l) === addedKey)) continue;
    return r;
  }
  return null;
}

/**
 * The cart once the guest takes a suggestion. Replace puts the target where the line was, with its
 * quantity and note (added to the target's own when it is in the cart already). Add puts in one.
 */
export function takeUpsell(cart: CartLine[], fromKey: string, u: Pick<GuestUpsell, "to" | "action">): CartLine[] {
  const to = targetKey(u);
  if (to === fromKey) return cart;
  if (u.action === "add") return setQuantity(cart, to, quantityOf(cart, to) + 1);
  const at = cart.findIndex((l) => lineKey(l) === fromKey);
  if (at < 0) return cart;
  const from = cart[at]!;
  const already = cart.find((l) => lineKey(l) === to);
  if (already) {
    const merged = { ...already, quantity: Math.min(MAX_QUANTITY, already.quantity + from.quantity) };
    return cart.filter((l) => l !== from).map((l) => (l === already ? merged : l));
  }
  const swapped: CartLine = {
    itemId: u.to.itemId,
    ...(u.to.sizeId && { sizeId: u.to.sizeId }),
    quantity: from.quantity,
    ...(from.notes && { notes: from.notes }),
  };
  return cart.map((l, n) => (n === at ? swapped : l));
}

/** What a rule costs the guest over what they picked: the target's price less the source's for Replace, the target's for Add. */
export function upsellExtra(action: UpsellAction, fromPaise: number, toPaise: number): number {
  return action === "replace" ? toPaise - fromPaise : toPaise;
}

/* ---------------------------------------------------------------- */
/* Checking a rule before it is saved                                 */
/* ---------------------------------------------------------------- */

/** What the office needs to know about menu items to check a rule. */
export type UpsellMenuItem = { id: string; name: string; isActive: boolean; sizeIds: readonly string[] };

/**
 * Throws a message for the office when a rule can't work: an item or size that isn't on the menu, a
 * target that needs a size picked, or a suggestion of the very line that was added.
 */
export function checkUpsellRule(rule: { from: UpsellLine; to: UpsellLine }, items: readonly UpsellMenuItem[]): void {
  const side = (line: UpsellLine, what: "added" | "suggested") => {
    const item = items.find((i) => i.id === line.itemId);
    if (!item || !item.isActive) throw new QrInputError(`The ${what} item is no longer on the menu. Reload the page.`);
    if (line.sizeId !== null && !item.sizeIds.includes(line.sizeId))
      throw new QrInputError(`That size of ${item.name} is no longer on the menu. Reload the page.`);
    return item;
  };
  side(rule.from, "added");
  const to = side(rule.to, "suggested");
  if (to.sizeIds.length > 0 && rule.to.sizeId === null) throw new QrInputError(`Pick which size of ${to.name} to suggest.`);
  // "Any size → the large one" is fine: the guest adding the large one simply isn't offered it.
  if (rule.from.itemId === rule.to.itemId && rule.from.sizeId === rule.to.sizeId) throw new QrInputError("Suggest something other than what the guest added.");
}
