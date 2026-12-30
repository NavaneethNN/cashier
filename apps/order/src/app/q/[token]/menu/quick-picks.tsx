"use client";

import type { ReactNode } from "react";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenuItem } from "@kg/qr/orders";
import { PickCard } from "./pick-card";
import type { ChangeCart, OpenItem } from "./types";

/** The rail of photo cards under the filters (lib/menu-layout.ts picks them). `below`: a suggestion for what was added here. */
export function QuickPicks({
  picks,
  cart,
  onChange,
  onOpen,
  below,
}: {
  picks: { item: GuestMenuItem; category: string }[];
  cart: CartLine[];
  onChange: ChangeCart;
  onOpen: OpenItem;
  below?: ReactNode;
}) {
  return (
    <section className="pt-7" aria-labelledby="guest-picks">
      <h2 id="guest-picks" className="caps px-4">
        Quick picks
      </h2>
      <ul className="rail mt-4 gap-3.5 px-4 pb-1">
        {picks.map((p) => (
          <PickCard key={p.item.id} item={p.item} category={p.category} cart={cart} onChange={onChange} onOpen={onOpen} />
        ))}
      </ul>
      {below && <div className="px-4">{below}</div>}
    </section>
  );
}
