import { formatRupees } from "@kg/core/cash";
import type { GuestMenuItem } from "@kg/qr/orders";
import { itemLabel, lineKey } from "@kg/qr/pricing";

/** One thing that can be in the cart, as the guest sees it. */
export type Line = { name: string; pricePaise: number; available: boolean; veg: boolean };

/** Each thing that can be in the cart, by its line key: an item, or an item in a size. */
export function cartLines(items: GuestMenuItem[]): Map<string, Line> {
  return new Map(
    items.flatMap((i) =>
      i.sizes.length
        ? i.sizes.map(
            (z) =>
              [
                lineKey({ itemId: i.id, sizeId: z.id }),
                { name: itemLabel(i.name, z.name), pricePaise: z.pricePaise, available: i.isAvailable, veg: i.isVeg },
              ] as const,
          )
        : [[i.id, { name: i.name, pricePaise: i.pricePaise, available: i.isAvailable, veg: i.isVeg }] as const],
    ),
  );
}

/** What the guest is told when their payment came after the order could be made. */
export const refundText = (paise: number) =>
  `Your payment of ${formatRupees(paise)} reached us too late to make the order. Please collect it back in cash at the counter and show this message.`;
