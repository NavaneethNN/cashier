"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Re-fetches the page's server data every `seconds` while the tab is visible
 * and nobody is typing in a field (so a refresh never interrupts an entry),
 * and right away when the tab comes back into view.
 */
export function AutoRefresh({ seconds, paused = false }: { seconds: number; paused?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (paused) return;
    const typing = () => {
      const el = document.activeElement;
      return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    };
    const tick = () => {
      if (!document.hidden && !typing()) router.refresh();
    };
    const timer = setInterval(tick, seconds * 1000);
    const onVisible = () => !document.hidden && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, seconds, paused]);
  return null;
}
