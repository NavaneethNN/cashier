"use client";

import { useEffect, useMemo, useState } from "react";
import { cartLines } from "@/lib/cart-lines";
import { cartKey } from "@/lib/guest-storage";
import { type CartLine, parseCart, reconcile } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";

/**
 * The guest's cart, kept on the phone for this screen's QR code. What the menu no longer has is dropped when it loads.
 * `lines`: each thing that can be in the cart; `prices`: their prices, for the totals.
 */
export function useGuestCart(token: string, menu: GuestMenu) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const items = useMemo(() => menu.flatMap((c) => c.items), [menu]);
  const lines = useMemo(() => cartLines(items), [items]);
  const prices = useMemo(() => new Map([...lines].map(([key, l]) => [key, l.pricePaise])), [lines]);

  useEffect(() => {
    const saved = reconcile(parseCart(localStorage.getItem(cartKey(token))), new Set(lines.keys()));
    // Loading the saved cart once the page is in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCart(saved);
  }, [token, lines]);
  const update = (next: CartLine[]) => {
    setCart(next);
    localStorage.setItem(cartKey(token), JSON.stringify(next));
  };
  return { cart, update, items, lines, prices };
}
