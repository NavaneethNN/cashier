"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { liveHeld } from "./use-live-hold";
import { LIVE_CHECK_MS, nextCheckDelay } from "./live-refresh";

export type LiveState = "live" | "offline" | "paused";

export type LiveVersion = {
  /** Checking for changes; offline (the last check failed, it keeps trying); paused after a long while unused. */
  state: LiveState;
  /** The page is refreshing to show a change. */
  refreshing: boolean;
  /** The server has a newer version than the page shows (a refresh is waiting, e.g. while someone types). */
  behind: boolean;
  /** When the page last refreshed for a change made elsewhere. */
  updatedAt: Date | null;
};

/** Using the page: wakes checks that slowed down or stopped (see ./live-refresh.ts). */
const ACTIVITY = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;

/**
 * Keeps a server-rendered page up to date while it is on screen. It asks `url` ({ version })
 * for the version of what the page shows (e.g. apps/cashier/src/lib/data/live-version.ts); when that is not
 * `version`, the one the page was rendered with, it refreshes the page's server data
 * (router.refresh: what is typed, the selected cell, filters, open panels and the scroll
 * position stay). One refresh at a time: a change made during one shows on the next check.
 * `hold` (or hold() true): a refresh now would interrupt something (typing in a cell, an open
 * confirmation, a correction being made), so it waits, asking again every second. It waits
 * the same way while a save on the page is in progress (useLiveHold), which refreshes the page
 * itself.
 * Signed out or no longer allowed (401, 403): the page is refreshed once, which sends the
 * person where they belong, and checking stops.
 * `stream` (push updates, packages/qr/src/live-stream.ts): a Server-Sent Events address that says
 * the moment something changed, so the page checks at once instead of on its next timer. While
 * pushes arrive the timer only runs every LIVE_PUSHED_CHECK_MS as a safety net; when they stop
 * (connection lost), the usual timed checks take over until they are back.
 */
export function useLiveVersion({
  url,
  version,
  hold,
  keepAlive,
  whileHidden = false,
  every = LIVE_CHECK_MS,
  stream,
}: {
  url: string;
  version: string;
  hold?: boolean | (() => boolean);
  /**
   * A screen watched without being touched (an orders screen, a guest's order tracker): after a
   * while with no change it checks every `keepAlive` ms instead of stopping.
   */
  keepAlive?: number;
  /** Goes on checking while the tab is behind another one (an orders screen that rings and prints). */
  whileHidden?: boolean;
  /**
   * The wait between checks while the page is in use (default LIVE_CHECK_MS). A guest's tracker
   * checks less often: thousands of phones checking every 3 s would be most of the app's requests.
   */
  every?: number;
  /** Push updates: an event stream that says when to check (see above). */
  stream?: string;
}): LiveVersion {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [state, setState] = useState<LiveState>("live");
  const [latest, setLatest] = useState<{ url: string; version: string } | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const shown = useRef(version);
  const busy = useRef(false);
  const holdRef = useRef(hold);
  /** After a refresh: check again if pushes are on (a change during the refresh would otherwise wait for the timer). */
  const afterRefresh = useRef<(() => void) | null>(null);
  const wasRefreshing = useRef(false);
  useEffect(() => {
    shown.current = version;
  }, [version]);
  useEffect(() => {
    busy.current = refreshing;
    if (wasRefreshing.current && !refreshing) afterRefresh.current?.();
    wasRefreshing.current = refreshing;
  }, [refreshing]);
  useEffect(() => {
    holdRef.current = hold;
  }, [hold]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let held: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    /** When the page last changed or was used. */
    let active = Date.now();
    /** The newest version the server reported. */
    let newest: string | null = null;
    let pace: "fast" | "slow" | "paused" = "fast";
    let source: EventSource | null = null;
    let reopen: ReturnType<typeof setTimeout> | undefined;
    /** Push updates are arriving (the stream said `ready`). */
    let pushed = false;

    const openStream = () => {
      clearTimeout(reopen);
      if (!stream || source || stopped || pace === "paused" || (document.hidden && !whileHidden)) return;
      if (typeof EventSource === "undefined") return;
      const es = (source = new EventSource(stream));
      es.addEventListener("ready", () => {
        if (source !== es) return;
        pushed = true;
        // Catch up on anything that changed before the stream was listening.
        void check();
      });
      es.addEventListener("down", () => {
        if (source !== es) return;
        pushed = false;
        schedule();
      });
      es.addEventListener("change", () => {
        if (source !== es) return;
        active = Date.now();
        void check();
      });
      es.onerror = () => {
        if (source !== es) return;
        // The browser opens the next stream by itself (each one ends after a few minutes); meanwhile
        // the timer takes over. A refused stream (not found, signed out) is closed: try again later.
        if (pushed) {
          pushed = false;
          schedule();
        }
        if (es.readyState === EventSource.CLOSED) {
          source = null;
          reopen = setTimeout(openStream, 30_000);
        }
      };
    };
    const closeStream = () => {
      clearTimeout(reopen);
      source?.close();
      source = null;
      if (pushed) {
        pushed = false;
        schedule();
      }
    };

    const refresh = () => {
      clearTimeout(held);
      if (stopped || newest === null || newest === shown.current || busy.current) return;
      const wait = holdRef.current;
      if (liveHeld() || (typeof wait === "function" ? wait() : wait === true)) {
        held = setTimeout(refresh, 1000);
        return;
      }
      busy.current = true;
      setUpdatedAt(new Date());
      startRefresh(() => router.refresh());
    };

    function schedule() {
      clearTimeout(timer);
      if (stopped || (document.hidden && !whileHidden)) return;
      const delay = nextCheckDelay(Date.now() - active, keepAlive, pushed, every);
      if (delay === null) {
        pace = "paused";
        setState("paused");
        closeStream();
        return;
      }
      pace = delay > every ? "slow" : "fast";
      timer = setTimeout(check, delay);
    }

    async function check() {
      clearTimeout(timer);
      if (stopped || (document.hidden && !whileHidden)) return;
      controller?.abort();
      const current = (controller = new AbortController());
      try {
        const res = await fetch(url, { cache: "no-store", signal: current.signal });
        if (stopped) return;
        if (res.status === 401 || res.status === 403) {
          stopped = true;
          router.refresh();
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { version?: unknown };
        if (typeof body.version !== "string") throw new Error("No version in the answer");
        if (stopped) return;
        const version = body.version;
        newest = version;
        setLatest((l) => (l?.url === url && l.version === version ? l : { url, version }));
        setState("live");
        if (version !== shown.current) {
          active = Date.now();
          refresh();
        }
      } catch {
        if (current.signal.aborted || stopped) return;
        setState("offline");
      }
      schedule();
    }

    /** The page is in use: check at once if checks had slowed down or stopped. */
    const onActivity = () => {
      active = Date.now();
      // While pushes arrive the timer is slow on purpose: using the page needs no extra check.
      if (pushed && pace !== "paused") return;
      if (pace !== "fast") {
        const wasPaused = pace === "paused";
        pace = "fast";
        if (wasPaused) openStream();
        void check();
      }
    };
    /** Back on the page (tab shown, window focused): check at once. */
    const onShown = () => {
      if (document.hidden) {
        if (!whileHidden) closeStream();
        return;
      }
      active = Date.now();
      pace = "fast";
      openStream();
      void check();
    };
    const onOnline = () => void check();

    afterRefresh.current = () => {
      if (pushed) void check();
    };
    timer = setTimeout(check, every);
    openStream();
    document.addEventListener("visibilitychange", onShown);
    window.addEventListener("focus", onShown);
    window.addEventListener("online", onOnline);
    for (const type of ACTIVITY) window.addEventListener(type, onActivity, { passive: true });
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(held);
      clearTimeout(reopen);
      source?.close();
      source = null;
      afterRefresh.current = null;
      controller?.abort();
      document.removeEventListener("visibilitychange", onShown);
      window.removeEventListener("focus", onShown);
      window.removeEventListener("online", onOnline);
      for (const type of ACTIVITY) window.removeEventListener(type, onActivity);
    };
  }, [url, router, keepAlive, whileHidden, every, stream]);

  return {
    state,
    refreshing,
    behind: latest !== null && latest.url === url && latest.version !== version,
    updatedAt,
  };
}
