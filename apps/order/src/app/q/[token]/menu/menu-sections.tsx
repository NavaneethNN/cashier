"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "cn";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";
import { ItemRow } from "./item-row";
import { sectionId } from "./scroll";
import type { ChangeCart, OpenItem } from "./types";

/**
 * The whole menu by category, each folding under its title, or a way to clear the filters when they leave nothing.
 * `below`: a suggestion under the item it is for.
 */
export function MenuSections({
  shown,
  closed,
  onFold,
  onClear,
  cart,
  onChange,
  onOpen,
  below,
}: {
  shown: GuestMenu;
  /** The categories folded shut. */
  closed: string[];
  onFold: (closed: string[]) => void;
  onClear: () => void;
  cart: CartLine[];
  onChange: ChangeCart;
  onOpen: OpenItem;
  below: (itemId: string) => ReactNode;
}) {
  if (shown.length === 0)
    return (
      <div className="px-6 pt-12 pb-6 text-center" data-testid="guest-nothing-found">
        <p className="text-muted-foreground">Nothing on the menu matches these filters.</p>
        <button type="button" className="mt-2 h-11 font-bold text-(--highlight)" onClick={onClear}>
          Clear filters
        </button>
      </div>
    );
  return shown.map((c, n) => {
    const folded = closed.includes(c.id);
    return (
      <section key={c.id} id={sectionId(c)} className="scroll-mt-[4.25rem]" data-testid={`guest-section-${c.name}`}>
        {n > 0 && <div className="h-2.5 bg-white/[0.035]" aria-hidden />}
        <h2>
          <button
            type="button"
            aria-expanded={!folded}
            className="flex min-h-16 w-full items-center gap-3 px-4 pt-3 text-left"
            onClick={() => onFold(folded ? closed.filter((x) => x !== c.id) : [...closed, c.id])}
            data-testid={`guest-category-${c.name}`}
          >
            <span className="font-headline min-w-0 flex-1 text-[1.1875rem]">
              {c.name} <span className="font-semibold text-muted-foreground tabular-nums">({c.items.length})</span>
            </span>
            <ChevronDown className={cn("size-5 shrink-0 transition-transform duration-300", folded && "-rotate-90")} aria-hidden />
          </button>
        </h2>
        {!folded && (
          <ul className="px-4">
            {c.items.map((i) => (
              <ItemRow key={i.id} item={i} cart={cart} onChange={onChange} onOpen={onOpen} below={below(i.id)} />
            ))}
          </ul>
        )}
      </section>
    );
  });
}
