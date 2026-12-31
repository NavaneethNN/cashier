"use client";

import { useCallback, useRef, useState } from "react";
import type { Line } from "@/lib/cart-lines";
import { closedKey, readClosed } from "@/lib/guest-storage";
import { answer } from "@/lib/motion";
import type { CartLine } from "@kg/qr/cart";
import { lineKey } from "@kg/qr/pricing";
import { type GuestUpsell, takeUpsell, targetKey, upsellFor } from "@kg/qr/upsell";
import type { Offer } from "./upsell-offer";

/**
 * The premium suggestion under an item just added (Admin → Upsell). Prices stay the menu's: the server prices the order.
 * `changed` is told of each new cart before it is kept, with where on the page it was made.
 */
export function useUpsellOffer({
  token,
  cart,
  lines,
  upsells,
  update,
}: {
  token: string;
  cart: CartLine[];
  lines: ReadonlyMap<string, Line>;
  upsells: GuestUpsell[];
  update: (next: CartLine[]) => void;
}) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const closed = useRef<Set<string> | null>(null);
  const closedNow = () => (closed.current ??= readClosed(token));
  const offerGone = useCallback(() => setOffer(null), []);
  const changed = (next: CartLine[], place?: Offer["place"]) => {
    const before = new Set(cart.map(lineKey));
    const added = next.map(lineKey).filter((key) => !before.has(key));
    if (added.length === 1 && place && upsells.length > 0) {
      const rule = upsellFor(upsells, added[0]!, next, (key) => lines.get(key)?.available === true, closedNow());
      if (rule) return setOffer({ rule, fromKey: added[0]!, place, taken: false });
    }
    if (!offer || offer.taken) return;
    // Something else was added, the line went, or the guest added the suggestion by themselves.
    if (added.length > 0 || !next.some((l) => lineKey(l) === offer.fromKey) || next.some((l) => lineKey(l) === targetKey(offer.rule))) setOffer(null);
  };
  const onOffer = offer && {
    take: () => {
      update(takeUpsell(cart, offer.fromKey, offer.rule));
      answer({ kind: "more" });
      setOffer({ ...offer, taken: true });
    },
    close: () => {
      const list = closedNow();
      list.add(offer.rule.id);
      try {
        sessionStorage.setItem(closedKey(token), JSON.stringify([...list]));
      } catch {}
      setOffer(null);
    },
    gone: offerGone,
  };
  return { offer, changed, onOffer };
}
