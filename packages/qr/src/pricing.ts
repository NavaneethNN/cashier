/**
 * Prices always come from the menu on the server; the guest only says what and how many.
 * Copied from Qros (packages/core/pricing.ts).
 */
import { QrInputError } from "./errors";

export interface CartLine {
  itemId: string;
  /** The size picked, for items sold in sizes. */
  sizeId?: string | null;
  quantity: number;
  notes?: string | null;
}

export interface MenuPrice {
  name: string;
  pricePaise: number;
  isAvailable: boolean;
  /** Sizes with their own prices; when there are any, the guest must pick one. */
  sizes?: readonly { id: string; name: string; pricePaise: number }[];
}

export interface PricedLine {
  itemId: string;
  sizeId: string | null;
  sizeName: string | null;
  name: string;
  pricePaise: number;
  quantity: number;
  notes: string | null;
}

/** Small limits keep a public order form from being used to flood the kitchen. */
export const MAX_LINES = 20;
export const MAX_QUANTITY = 20;
export const MAX_NOTES = 120;

/** An item in a size is its own line. */
export const lineKey = (l: { itemId: string; sizeId?: string | null }) => (l.sizeId ? `${l.itemId}|${l.sizeId}` : l.itemId);

/** "Popcorn (Large)". */
export const itemLabel = (name: string, sizeName: string | null | undefined) => (sizeName ? `${name} (${sizeName})` : name);

export function priceLines(lines: readonly CartLine[], menu: ReadonlyMap<string, MenuPrice>): { lines: PricedLine[]; subtotalPaise: number } {
  if (lines.length === 0) throw new QrInputError("Your order is empty.");
  if (lines.length > MAX_LINES) throw new QrInputError(`An order can have at most ${MAX_LINES} items.`);
  const seen = new Set<string>();
  const priced = lines.map((line) => {
    const key = lineKey(line);
    if (seen.has(key)) throw new QrInputError("An item is in your order twice. Reload the page and try again.");
    seen.add(key);
    const item = menu.get(line.itemId);
    if (!item) throw new QrInputError("An item in your order is no longer on the menu.", true);
    if (!item.isAvailable) throw new QrInputError(`${item.name} just sold out. Remove it to continue.`, true);
    const sizes = item.sizes ?? [];
    const size = sizes.find((z) => z.id === line.sizeId);
    if (sizes.length > 0 ? !size : line.sizeId) throw new QrInputError(`The sizes of ${item.name} just changed. Remove it and add it again.`, true);
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_QUANTITY) {
      throw new QrInputError(`Quantity must be between 1 and ${MAX_QUANTITY}.`);
    }
    const notes = line.notes?.trim().slice(0, MAX_NOTES) || null;
    return {
      itemId: line.itemId,
      sizeId: size?.id ?? null,
      sizeName: size?.name ?? null,
      name: item.name,
      pricePaise: size?.pricePaise ?? item.pricePaise,
      quantity: line.quantity,
      notes,
    };
  });
  const subtotalPaise = priced.reduce((sum, l) => sum + l.pricePaise * l.quantity, 0);
  return { lines: priced, subtotalPaise };
}
