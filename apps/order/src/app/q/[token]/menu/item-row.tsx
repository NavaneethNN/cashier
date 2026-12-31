"use client";

import { type MouseEvent, type ReactNode, useState } from "react";
import { cn } from "cn";
import { photoUrl } from "@/lib/menu-items";
import { formatRupeesShort } from "@kg/core/cash";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenuItem } from "@kg/qr/orders";
import { ItemAction } from "./item-action";
import type { ChangeCart, OpenItem } from "./types";
import { VegMark } from "./veg-mark";

function Price({ item: i }: { item: GuestMenuItem }) {
  return (
    <span className="font-display font-semibold tabular-nums">
      {i.sizes.length > 1 && <span className="mr-1 text-[13px] font-medium text-muted-foreground">from</span>}
      {formatRupeesShort(i.pricePaise)}
    </span>
  );
}

/**
 * One item in the menu: what it is on the left, its photo on the right with ADD sitting on the photo's edge.
 * Without a photo, ADD stands alone on the right. Tapping the photo or the name opens the item's sheet.
 * `category`: shown in search results. `below`: a suggestion for what was just added, under the row.
 */
export function ItemRow({
  item: i,
  category,
  cart,
  onChange,
  onOpen,
  below,
}: {
  item: GuestMenuItem;
  category?: string;
  cart: CartLine[];
  onChange: ChangeCart;
  onOpen: OpenItem;
  below?: ReactNode;
}) {
  const [more, setMore] = useState(false);
  const open = (e: MouseEvent) => {
    e.preventDefault();
    onOpen(i);
  };
  return (
    <>
      <li className={cn("dashed flex gap-4 border-b py-6 last:border-b-0", below && "border-b-0 pb-1")} data-testid={`guest-item-${i.name}`} data-item>
        <div className={cn("min-w-0 flex-1", !i.isAvailable && "opacity-55")}>
          <div className="flex items-center gap-2">
            <VegMark veg={i.isVeg} />
            {category && <span className="truncate text-[13px] font-medium text-muted-foreground">{category}</span>}
          </div>
          <button type="button" className="mt-1.5 block text-left" onClick={open}>
            <h3 className="font-display text-[17px] leading-snug font-bold text-balance" data-name>
              {i.name}
            </h3>
          </button>
          <p className="mt-1">
            <Price item={i} />
          </p>
          {i.description && <p className={cn("mt-2 text-sm leading-normal text-muted-foreground", !more && "line-clamp-2")}>{i.description}</p>}
          {i.description && i.description.length > 70 && !more && (
            <button type="button" className="h-8 text-sm font-bold text-foreground/85" onClick={() => setMore(true)}>
              more
            </button>
          )}
        </div>
        <div className={cn("flex shrink-0 flex-col items-center", i.photoId ? "w-[9.25rem]" : "w-[6.75rem] justify-center")}>
          {i.photoId && (
            <button type="button" className="press block w-full" onClick={open} aria-label={`More about ${i.name}`}>
              {/* Already small, and served from this site: next/image would only add a step. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photoUrl(i.photoId)}
                alt=""
                loading="lazy"
                className={cn("dim aspect-[37/35] w-full rounded-2xl bg-muted object-cover", !i.isAvailable && "opacity-50 grayscale")}
              />
            </button>
          )}
          <div className={cn("relative", i.photoId && "-mt-5")}>
            <ItemAction item={i} cart={cart} onChange={onChange} onOpen={onOpen} />
          </div>
          {i.sizes.length > 0 && i.isAvailable && <span className="mt-1.5 text-xs text-muted-foreground">Customisable</span>}
        </div>
      </li>
      {/* Its own row, so the flight of what is added next still starts at the item's photo. */}
      {below && <li className="dashed border-b pb-5 last:border-b-0">{below}</li>}
    </>
  );
}
