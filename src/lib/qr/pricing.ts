/**
 * Prices always come from the menu on the server; the guest only says what and how many.
 * Copied from Qros (packages/core/pricing.ts).
 */
import { QrInputError } from "./errors.ts";

export interface CartLine {
  itemId: string;
  quantity: number;
  notes?: string | null;
}

export interface MenuPrice {
  name: string;
  pricePaise: number;
  isAvailable: boolean;
}

export interface PricedLine {
  itemId: string;
  name: string;
  pricePaise: number;
  quantity: number;
  notes: string | null;
}

/** Small limits keep a public order form from being used to flood the kitchen. */
export const MAX_LINES = 20;
export const MAX_QUANTITY = 20;
export const MAX_NOTES = 120;

export function priceLines(
  lines: readonly CartLine[],
  menu: ReadonlyMap<string, MenuPrice>,
): { lines: PricedLine[]; subtotalPaise: number } {
  if (lines.length === 0) throw new QrInputError("Your order is empty.");
  if (lines.length > MAX_LINES) throw new QrInputError(`An order can have at most ${MAX_LINES} items.`);
  const seen = new Set<string>();
  const priced = lines.map((line) => {
    if (seen.has(line.itemId)) throw new QrInputError("An item is in your order twice. Reload the page and try again.");
    seen.add(line.itemId);
    const item = menu.get(line.itemId);
    if (!item) throw new QrInputError("An item in your order is no longer on the menu.", true);
    if (!item.isAvailable) throw new QrInputError(`${item.name} just sold out. Remove it to continue.`, true);
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_QUANTITY) {
      throw new QrInputError(`Quantity must be between 1 and ${MAX_QUANTITY}.`);
    }
    const notes = line.notes?.trim().slice(0, MAX_NOTES) || null;
    return { itemId: line.itemId, name: item.name, pricePaise: item.pricePaise, quantity: line.quantity, notes };
  });
  const subtotalPaise = priced.reduce((sum, l) => sum + l.pricePaise * l.quantity, 0);
  return { lines: priced, subtotalPaise };
}
