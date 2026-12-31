"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { ShoppingBag, X } from "lucide-react";
import { cn } from "cn";
import { CategoryArt } from "@/components/category-icon";
import { Roll } from "@/components/roll";
import { SheetFooter } from "@/components/sheet";
import { countOf, photoUrl } from "@/lib/menu-items";
import { welcome } from "@/lib/motion";
import { formatRupeesShort } from "@kg/core/cash";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenuItem } from "@kg/qr/orders";
import { lineKey } from "@kg/qr/pricing";
import { DialogDescription, DialogTitle } from "@kg/ui/dialog";
import { AddButton } from "./add-button";
import type { ChangeCart } from "./types";
import { VegMark } from "./veg-mark";

/**
 * An item's own sheet: the big photo, the whole description, and ADD (or a line with ADD for each size).
 * What is added shows at once in the cart bar behind it.
 */
export function ItemSheet({
  item: i,
  category,
  cart,
  onChange,
  onClose,
  below,
}: {
  item: GuestMenuItem;
  category: string;
  cart: CartLine[];
  onChange: ChangeCart;
  onClose: () => void;
  /** A suggestion for what was just added in the sheet. */
  below?: ReactNode;
}) {
  /** Where an added size lands: the Done button, since the cart bar is behind the sheet. */
  const slot = useRef<HTMLSpanElement>(null);
  /** Something went in while the sheet was open: the cart bar takes it in once the sheet has gone. */
  const added = useRef(false);
  useEffect(() => () => void (added.current && welcome()), []);
  const change: ChangeCart = (next, feel) => {
    if (feel.kind !== "less") added.current = true;
    // An item in sizes has a Done button to land in; one without only fills its ADD with gold.
    onChange(next, feel.kind !== "new" ? feel : i.sizes.length > 0 ? { ...feel, to: () => slot.current } : { kind: "more" });
  };
  const n = countOf(cart, i.id);
  const total = cart.reduce((sum, l) => {
    if (l.itemId !== i.id) return sum;
    const price = l.sizeId ? i.sizes.find((s) => s.id === l.sizeId)?.pricePaise : i.pricePaise;
    return sum + (price ?? 0) * l.quantity;
  }, 0);
  return (
    <>
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain" data-item>
        {i.photoId ? (
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoUrl(i.photoId)} alt="" className={cn("dim aspect-[4/3] w-full bg-muted object-cover", !i.isAvailable && "grayscale")} />
            <span className="absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-popover to-transparent" aria-hidden />
          </div>
        ) : (
          <CategoryArt name={category} className="h-40 w-full" icon="size-16" />
        )}
        <button
          type="button"
          className="absolute top-3 right-3 flex size-10 items-center justify-center rounded-full bg-background/80 backdrop-blur-md"
          aria-label="Close"
          onClick={onClose}
          data-testid="guest-item-close"
        >
          <X className="size-5" />
        </button>
        <div className="px-5 pt-3 pb-5">
          <div className="flex items-center gap-2">
            <VegMark veg={i.isVeg} />
            <span className="text-[13px] font-medium text-muted-foreground">{category}</span>
          </div>
          <DialogTitle className="font-headline mt-2 text-2xl">{i.name}</DialogTitle>
          <DialogDescription className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
            {i.description || (i.isAvailable ? (i.sizes.length > 0 ? "Comes in more than one size." : "Brought to your seat.") : "Sold out for now.")}
          </DialogDescription>
          {i.sizes.length > 0 && i.isAvailable && (
            <div className="mt-5">
              <p className="caps">Choose a size</p>
              <ul className="mt-2 divide-y divide-white/8 rounded-2xl bg-white/4 px-4">
                {i.sizes.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="font-display block font-bold">{s.name}</span>
                      <span className="block text-sm text-muted-foreground tabular-nums">{formatRupeesShort(s.pricePaise)}</span>
                    </span>
                    <AddButton name={`${i.name} ${s.name}`} id={lineKey({ itemId: i.id, sizeId: s.id })} cart={cart} onChange={change} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {below}
        </div>
      </div>
      <SheetFooter>
        {!i.isAvailable ? (
          <p className="py-3 text-center font-semibold text-muted-foreground">Sold out for now</p>
        ) : i.sizes.length > 0 ? (
          <button
            type="button"
            className={cn(
              "press font-display relative flex h-14 w-full items-center gap-3 overflow-hidden rounded-2xl px-2.5 text-[17px] font-bold tabular-nums transition-colors duration-300",
              n > 0 ? "gold" : "raised text-muted-foreground",
            )}
            onClick={onClose}
            data-testid="guest-item-done"
          >
            <span className="order-light" data-order-light aria-hidden />
            <span ref={slot} className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", n > 0 ? "bg-black/12" : "bg-white/6")} aria-hidden>
              <ShoppingBag className="size-[18px]" />
            </span>
            {n > 0 ? (
              <>
                <span className="min-w-0 flex-1 text-left leading-tight">
                  <Roll value={n} text={(x) => `${x} added`} className="text-base font-extrabold" />
                  <Roll value={total} text={formatRupeesShort} className="text-[13px] font-semibold opacity-75" />
                </span>
                <span className="pr-2 font-extrabold">Done</span>
              </>
            ) : (
              <span className="min-w-0 flex-1 pr-11 text-center">Pick a size above</span>
            )}
          </button>
        ) : (
          <div className="flex items-center gap-4">
            <span className="font-display min-w-0 flex-1 text-xl font-extrabold tabular-nums">{formatRupeesShort(i.pricePaise)}</span>
            <AddButton name={i.name} id={lineKey({ itemId: i.id })} cart={cart} onChange={change} wide />
          </div>
        )}
      </SheetFooter>
    </>
  );
}
