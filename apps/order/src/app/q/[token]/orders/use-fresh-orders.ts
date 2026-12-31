"use client";

import { useEffect, useState } from "react";
import { type GuestOrderCard, stillOpen } from "@kg/qr/guest-history";
import { type KeptOrder, readHistory, saveCards } from "@/lib/order-history";

/** As often as an order's own page asks (components/order-live.tsx). */
const EVERY_MS = 10_000;
/** A hall's weak signal can leave a request hanging: given up, and asked again. */
const GIVE_UP_MS = 8_000;

type Answer = { version: string; now: number; orders: GuestOrderCard[] | null };

/**
 * Brings the kept orders up to date: when the page opens or comes back to the front, and every few seconds while one
 * of them can still change. True when the server can't be reached; it keeps trying.
 */
export function useFreshOrders(kept: KeptOrder[] | null): boolean {
  const [unreachable, setUnreachable] = useState(false);
  const ids = kept?.map((o) => o.id).join() ?? "";
  useEffect(() => {
    if (!ids) return;
    let version: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asking: AbortController | undefined;
    const look = async () => {
      clearTimeout(timer);
      asking?.abort();
      const asked = readHistory();
      if (document.hidden || asked.length === 0) return;
      const mine = (asking = new AbortController());
      const giveUp = setTimeout(() => mine.abort(), GIVE_UP_MS);
      const headers: Record<string, string> = { "x-orders": asked.map((o) => `${o.id}.${o.key}`).join(), ...(version !== null && { "x-seen": version }) };
      const answer = await fetch("/api/orders", { headers, cache: "no-store", signal: mine.signal })
        .then((res) => (res.ok ? (res.json() as Promise<Answer>) : null))
        .catch(() => null);
      clearTimeout(giveUp);
      // Asked again since, or the page was left.
      if (asking !== mine) return;
      setUnreachable(answer === null);
      if (answer) {
        version = answer.version;
        if (answer.orders) saveCards(asked, { now: answer.now, orders: answer.orders });
      }
      if (!answer || readHistory().some((o) => !o.card || stillOpen(o.card))) timer = setTimeout(look, EVERY_MS);
    };
    const again = () => void look();
    again();
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      clearTimeout(timer);
      asking?.abort();
      asking = undefined;
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [ids]);
  return unreachable;
}
