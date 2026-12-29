/**
 * The guest's cart: what and how many. Prices are only shown here; the server prices the order.
 * Copied from Qros (packages/venue/lib/cart.ts).
 */
import { lineKey, MAX_LINES, MAX_NOTES, MAX_QUANTITY } from "./pricing";

export interface CartLine {
  itemId: string;
  sizeId?: string;
  quantity: number;
  notes?: string;
}

/** `key` is the line's (an item, or an item in a size: `lineKey`). */
const lineOf = (key: string): Pick<CartLine, "itemId" | "sizeId"> => {
  const [itemId, sizeId] = key.split("|");
  return sizeId ? { itemId: itemId!, sizeId } : { itemId: itemId! };
};

export function setQuantity(cart: CartLine[], key: string, quantity: number): CartLine[] {
  const q = Math.max(0, Math.min(MAX_QUANTITY, Math.trunc(quantity)));
  if (q === 0) return cart.filter((l) => lineKey(l) !== key);
  if (!cart.some((l) => lineKey(l) === key)) return cart.length >= MAX_LINES ? cart : [...cart, { ...lineOf(key), quantity: q }];
  return cart.map((l) => (lineKey(l) === key ? { ...l, quantity: q } : l));
}

export function setNotes(cart: CartLine[], key: string, notes: string): CartLine[] {
  return cart.map((l) => (lineKey(l) === key ? { ...l, notes: notes.slice(0, MAX_NOTES) || undefined } : l));
}

export function quantityOf(cart: CartLine[], key: string) {
  return cart.find((l) => lineKey(l) === key)?.quantity ?? 0;
}

/** Drops lines for items (or sizes) that left the menu; keeps sold-out ones so the guest sees what happened. */
export function reconcile(cart: CartLine[], menuKeys: ReadonlySet<string>): CartLine[] {
  const next = cart.filter((l) => menuKeys.has(lineKey(l)));
  return next.length === cart.length ? cart : next;
}

export function totals(cart: CartLine[], prices: ReadonlyMap<string, number>) {
  let count = 0;
  let subtotalPaise = 0;
  for (const l of cart) {
    count += l.quantity;
    subtotalPaise += (prices.get(lineKey(l)) ?? 0) * l.quantity;
  }
  return { count, subtotalPaise };
}

/** Parses stored JSON defensively: anything malformed becomes an empty cart. */
export function parseCart(raw: string | null): CartLine[] {
  try {
    const data: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(data)) return [];
    return data
      .filter((l): l is CartLine => typeof l?.itemId === "string" && Number.isInteger(l?.quantity) && l.quantity > 0)
      .map((l) => ({
        itemId: l.itemId,
        ...(typeof l.sizeId === "string" && { sizeId: l.sizeId }),
        quantity: Math.min(l.quantity, MAX_QUANTITY),
        notes: typeof l.notes === "string" ? l.notes : undefined,
      }))
      .slice(0, MAX_LINES);
  } catch {
    return [];
  }
}
