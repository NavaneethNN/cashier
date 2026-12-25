"use client";

import { useEffect } from "react";

/** Saves in progress on this page, and when the last one ended. */
let holds = 0;
let releasedAt = 0;
/** After a save, the page it refreshes may take a moment more to show. */
const SETTLE_MS = 1500;

/**
 * While `on` (a save in progress), live updates (useLiveVersion) wait: the save refreshes the
 * page itself when it is done, so a live refresh meanwhile would only fetch the same page again.
 */
export function useLiveHold(on: boolean) {
  useEffect(() => {
    if (!on) return;
    holds += 1;
    return () => {
      holds -= 1;
      releasedAt = Date.now();
    };
  }, [on]);
}

/** A save is in progress or has just ended (see useLiveHold). */
export function liveHeld(): boolean {
  return holds > 0 || Date.now() - releasedAt < SETTLE_MS;
}
