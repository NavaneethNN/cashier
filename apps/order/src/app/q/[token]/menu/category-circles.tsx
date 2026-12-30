"use client";

import { CategoryArt } from "@/components/category-icon";
import { photoOf } from "@/lib/menu-layout";
import { countOf, photoUrl } from "@/lib/menu-items";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";
import type { Category } from "./types";

/** "What are you craving?": a circle for each category, with how many of it are in the order. */
export function CategoryCircles({ menu, cart, onPick }: { menu: GuestMenu; cart: CartLine[]; onPick: (c: Category) => void }) {
  return (
    <section className="pt-6" aria-labelledby="guest-craving">
      <h2 id="guest-craving" className="font-headline px-4 text-xl">
        What are you craving?
      </h2>
      <ul className="rail mt-3 gap-1 px-2.5 pb-1" data-testid="guest-categories">
        {menu.map((c) => {
          const n = c.items.reduce((sum, i) => sum + countOf(cart, i.id), 0);
          const photo = photoOf(c);
          return (
            <li key={c.id} className="shrink-0">
              <button
                type="button"
                className="press flex w-[5.5rem] flex-col items-center gap-2 py-1"
                onClick={() => onPick(c)}
                aria-label={n > 0 ? `${c.name}, ${n} in your order` : c.name}
                data-testid={`guest-circle-${c.name}`}
              >
                <span className="relative">
                  {photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photoUrl(photo)} alt="" className="dim size-[4.5rem] rounded-full bg-muted object-cover ring-1 ring-white/10" />
                  ) : (
                    <CategoryArt name={c.name} className="size-[4.5rem] rounded-full ring-1 ring-white/10" icon="size-8" />
                  )}
                  {n > 0 && (
                    <span className="pop gold absolute -top-0.5 -right-0.5 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[13px] font-extrabold tabular-nums ring-2 ring-background">
                      {n}
                    </span>
                  )}
                </span>
                <span className="w-full truncate text-center text-[13px] leading-tight font-semibold text-foreground/90">{c.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
