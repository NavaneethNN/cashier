/**
 * The guest's cart: what and how many. Prices are only shown here; the server prices the order.
 * Copied from Qros (packages/venue/lib/cart.ts).
 */
import { MAX_LINES, MAX_NOTES, MAX_QUANTITY } from "./pricing.ts";

export interface CartLine {
  itemId: string;
  quantity: number;
  notes?: string;
}

export function setQuantity(cart: CartLine[], itemId: string, quantity: number): CartLine[] {
  const q = Math.max(0, Math.min(MAX_QUANTITY, Math.trunc(quantity)));
  if (q === 0) return cart.filter((l) => l.itemId !== itemId);
  if (!cart.some((l) => l.itemId === itemId)) return cart.length >= MAX_LINES ? cart : [...cart, { itemId, quantity: q }];
  return cart.map((l) => (l.itemId === itemId ? { ...l, quantity: q } : l));
}

export function setNotes(cart: CartLine[], itemId: string, notes: string): CartLine[] {
  return cart.map((l) => (l.itemId === itemId ? { ...l, notes: notes.slice(0, MAX_NOTES) || undefined } : l));
}

export function quantityOf(cart: CartLine[], itemId: string) {
  return cart.find((l) => l.itemId === itemId)?.quantity ?? 0;
}

/** Drops lines for items that left the menu; keeps sold-out ones so the guest sees what happened. */
export function reconcile(cart: CartLine[], menuIds: ReadonlySet<string>): CartLine[] {
  const next = cart.filter((l) => menuIds.has(l.itemId));
  return next.length === cart.length ? cart : next;
}

export function totals(cart: CartLine[], prices: ReadonlyMap<string, number>) {
  let count = 0;
  let subtotalPaise = 0;
  for (const l of cart) {
    count += l.quantity;
    subtotalPaise += (prices.get(l.itemId) ?? 0) * l.quantity;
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
      .map((l) => ({ itemId: l.itemId, quantity: Math.min(l.quantity, MAX_QUANTITY), notes: typeof l.notes === "string" ? l.notes : undefined }))
      .slice(0, MAX_LINES);
  } catch {
    return [];
  }
}
