"use client";

import { CategoryArt } from "@/components/category-icon";
import { photoUrl } from "@/lib/menu-items";
import { formatRupeesShort } from "@kg/core/cash";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenuItem } from "@kg/qr/orders";
import { ItemAction } from "./item-action";
import type { ChangeCart, OpenItem } from "./types";
import { VegMark } from "./veg-mark";

/** A big card for the rail of quick picks: the price over the photo (or the category's art), ADD under it. */
export function PickCard({
  item: i,
  category,
  cart,
  onChange,
  onOpen,
}: {
  item: GuestMenuItem;
  category: string;
  cart: CartLine[];
  onChange: ChangeCart;
  onOpen: OpenItem;
}) {
  return (
    <li className="w-[10.5rem] shrink-0" data-item data-testid={`guest-pick-card-${i.name}`}>
      <button type="button" className="press relative block w-full overflow-hidden rounded-2xl" onClick={() => onOpen(i)} aria-label={`More about ${i.name}`}>
        {i.photoId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl(i.photoId)} alt="" loading="lazy" className="dim aspect-[4/4.3] w-full bg-muted object-cover" />
        ) : (
          <CategoryArt name={category} className="aspect-[4/4.3] w-full" icon="size-14 -translate-y-3" />
        )}
        <span className="photo-shade absolute inset-0" aria-hidden />
        <span className="absolute top-2.5 left-2.5 rounded-md bg-background/85 p-1 backdrop-blur-sm">
          <VegMark veg={i.isVeg} />
        </span>
        <span className="font-display absolute bottom-2.5 left-3 text-left leading-none">
          {i.sizes.length > 1 && <span className="block text-[11px] font-bold tracking-wider text-foreground/75 uppercase">from</span>}
          <span className="text-[1.375rem] font-extrabold tracking-tight tabular-nums">{formatRupeesShort(i.pricePaise)}</span>
        </span>
      </button>
      <button type="button" className="mt-2.5 block w-full text-left" onClick={() => onOpen(i)}>
        <span className="font-display block truncate text-[15px] leading-snug font-bold">{i.name}</span>
        <span className="block truncate text-[13px] text-muted-foreground">{category}</span>
      </button>
      <div className="mt-2">
        <ItemAction item={i} cart={cart} onChange={onChange} onOpen={onOpen} />
      </div>
    </li>
  );
}
