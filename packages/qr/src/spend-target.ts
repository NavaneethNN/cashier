/**
 * Spend target (Admin → Upsell): when a guest first opens their bill, they get one target a little
 * above their total, and money off once their order reaches it. Pure: shared by the server, which
 * decides and checks everything, and the guest page, which only shows it.
 *
 * The target is worked out from the menu's own prices, never set by hand:
 * - `minGap`: just past the cheap end of the menu (the bottom tenth of prices, + ₹5, to the next ₹10),
 *   so one packaged drink, puff or size upgrade can't reach it.
 * - The gap is that, or 15% of the cart when that is more.
 * - It then lands ₹10 past a menu price: the cheapest "anchor" price that covers the gap, where an
 *   anchor is a price with no other price within ₹10 above it. So the one item a guest would most
 *   likely add to close it leaves them ₹10 short, and back on the menu (₹220 → ₹360 with ₹130
 *   ice creams), and no single item closes it exactly.
 * - Money off is a tenth of the target, down to ₹10, at most ₹150.
 *
 * One target per phone and per seat for the show (for the day without shows): a guest can't take
 * items out to get a nearer one, or order again for a second one.
 */

/** How far past an anchor price the target lands. */
export const SHORT_PAISE = 1000;
/** Bigger carts need at least this share more. */
export const CART_SHARE = 0.15;
export const REWARD_SHARE = 0.1;
export const MAX_REWARD_PAISE = 15000;
const TEN = 1000;

export type SpendTarget = { targetPaise: number; rewardPaise: number };
/** What the guest page gets: the target, kept once given. `used`: an order already had it. */
export type GuestSpendTarget = SpendTarget & { id: string; used: boolean };

const upTo = (paise: number, step: number) => Math.ceil(paise / step) * step;

/** Every price a guest can add: each item's, or each of its sizes'. */
export function menuPrices(items: readonly { pricePaise: number; isAvailable: boolean; sizes?: readonly { pricePaise: number }[] }[]): number[] {
  return items
    .filter((i) => i.isAvailable)
    .flatMap((i) => (i.sizes?.length ? i.sizes.map((z) => z.pricePaise) : [i.pricePaise]))
    .filter((p) => Number.isInteger(p) && p > 0);
}

/** The smallest gap: just past the cheap end of the menu. */
export function minGap(prices: readonly number[]): number {
  const sorted = [...prices].sort((a, b) => a - b);
  const cheap = sorted[Math.max(0, Math.ceil(sorted.length * 0.1) - 1)]!;
  return upTo(cheap + 500, TEN);
}

/** Prices a target can land ₹10 past: no other price sits inside those ₹10. */
export function anchorPrices(prices: readonly number[]): number[] {
  const distinct = [...new Set(prices)].sort((a, b) => a - b);
  return distinct.filter((a) => !distinct.some((p) => p > a && p <= a + SHORT_PAISE));
}

export function rewardFor(targetPaise: number): number {
  return Math.min(MAX_REWARD_PAISE, Math.floor((targetPaise * REWARD_SHARE) / TEN) * TEN);
}

/** The target for a cart, from the menu's prices. Null when there is nothing to work from. */
export function planTarget(cartPaise: number, prices: readonly number[]): SpendTarget | null {
  if (!Number.isInteger(cartPaise) || cartPaise <= 0 || prices.length === 0) return null;
  const base = Math.max(minGap(prices), Math.round(cartPaise * CART_SHARE));
  const anchor = anchorPrices(prices).find((a) => a >= base);
  const gap = anchor === undefined ? upTo(base, TEN) : anchor + SHORT_PAISE;
  const targetPaise = cartPaise + gap;
  const rewardPaise = rewardFor(targetPaise);
  return rewardPaise > 0 ? { targetPaise, rewardPaise } : null;
}

/** Money off this subtotal: the reward once it reaches the target. */
export const discountFor = (target: SpendTarget | null | undefined, subtotalPaise: number): number =>
  target && subtotalPaise >= target.targetPaise ? Math.min(target.rewardPaise, subtotalPaise) : 0;

/**
 * What to give back when parts of a discounted order are cancelled: their menu value less their share
 * of the discount, never more than is left of what was paid. A whole order gives back all that is left.
 */
export function cancelRefund(o: { subtotalPaise: number; discountPaise: number; cancelledLinesPaise: number; refundedPaise: number; whole: boolean }): number {
  const paid = o.subtotalPaise - o.discountPaise;
  const left = Math.max(0, paid - o.refundedPaise);
  if (o.whole) return left;
  const share = o.subtotalPaise > 0 ? Math.round((o.discountPaise * o.cancelledLinesPaise) / o.subtotalPaise) : 0;
  return Math.min(left, Math.max(0, o.cancelledLinesPaise - share));
}
