"use client";

import { useEffect, useState } from "react";
import type { Attention } from "@/lib/qr/attention";

const CHECK_MS = 8_000;
const HIDDEN_MS = 30_000;

/** The orders waiting for this person, asked for every few seconds (less often behind another tab). */
export function useWaitingOrders(enabled: boolean): Attention[] {
  const [orders, setOrders] = useState<Attention[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let version = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    async function check() {
      clearTimeout(timer);
      controller?.abort();
      const current = (controller = new AbortController());
      try {
        const res = await fetch(`/api/qr/waiting?v=${encodeURIComponent(version)}`, { cache: "no-store", signal: current.signal });
        if (stopped) return;
        // Signed out, or the role no longer has Orders.
        if (res.status === 401 || res.status === 403) return setOrders([]);
        if (res.ok) {
          const body = (await res.json()) as { version: string; orders?: Attention[] };
          if (stopped) return;
          version = body.version;
          if (body.orders) setOrders(body.orders);
        }
      } catch {
        // Offline: the next check tries again.
        if (stopped || current.signal.aborted) return;
      }
      timer = setTimeout(check, document.hidden ? HIDDEN_MS : CHECK_MS);
    }
    const onShown = () => {
      if (!document.hidden) void check();
    };
    void check();
    document.addEventListener("visibilitychange", onShown);
    window.addEventListener("online", check);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onShown);
      window.removeEventListener("online", check);
    };
  }, [enabled]);
  return orders;
}
