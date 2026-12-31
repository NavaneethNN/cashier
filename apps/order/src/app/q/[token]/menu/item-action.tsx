"use client";

import { Plus } from "lucide-react";
import { cn } from "cn";
import { countOf } from "@/lib/menu-items";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenuItem } from "@kg/qr/orders";
import { lineKey } from "@kg/qr/pricing";
import { AddButton } from "./add-button";
import type { ChangeCart, OpenItem } from "./types";

/**
 * The button under an item's photo. An item in sizes opens its sheet to choose ("Customisable" says so);
 * a sold-out one says so instead.
 */
export function ItemAction({ item: i, cart, onChange, onOpen }: { item: GuestMenuItem; cart: CartLine[]; onChange: ChangeCart; onOpen: OpenItem }) {
  if (!i.isAvailable)
    return (
      <span className="raised flex h-10 w-[6.75rem] items-center justify-center rounded-xl text-[13px] font-bold tracking-wide text-muted-foreground uppercase">
        Sold out
      </span>
    );
  if (i.sizes.length === 0) return <AddButton name={i.name} id={lineKey({ itemId: i.id })} cart={cart} onChange={onChange} />;
  const n = countOf(cart, i.id);
  return (
    <button
      type="button"
      className={cn(
        "press font-display relative h-10 w-[6.75rem] rounded-xl text-[15px] font-extrabold tracking-wide shadow-lg shadow-black/50",
        n > 0 ? "gold" : "raised text-(--highlight)",
      )}
      aria-label={n > 0 ? `${i.name}, ${n} in your order. Choose sizes` : `Add ${i.name}, choose a size`}
      onClick={() => onOpen(i)}
      data-testid={`guest-add-${i.name}`}
    >
      {n > 0 ? <span className="pop inline-block tabular-nums">{n} added</span> : "ADD"}
      {n === 0 && <Plus className="absolute top-1 right-1.5 size-3.5" strokeWidth={3} aria-hidden />}
    </button>
  );
}
