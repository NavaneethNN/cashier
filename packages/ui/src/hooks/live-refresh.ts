/*
 * How often a live page (Stock Closing, a staff count) asks the server whether what it
 * shows has changed (see packages/ui/src/hooks/use-live-version.ts). Every few seconds while the page
 * is on screen; after a while with no change and nobody using it, less often; after a long
 * while, not at all, so a page left open on a screen lets the database sleep. Any key, tap
 * or pointer movement, or coming back to the page, checks at once and starts again.
 */

export const LIVE_CHECK_MS = 3_000;
export const LIVE_SLOW_CHECK_MS = 15_000;
export const LIVE_SLOW_AFTER_MS = 10 * 60_000;
export const LIVE_PAUSE_AFTER_MS = 30 * 60_000;
/**
 * While push updates arrive (useLiveVersion's `stream`), a change shows within about a second, so the
 * timed check is only a safety net in case a push goes missing.
 */
export const LIVE_PUSHED_CHECK_MS = 30_000;

/** The wait before the next check, `idleMs` after the page last changed or was used; null: stop until it is used. */
export function checkDelay(idleMs: number): number | null {
  if (idleMs >= LIVE_PAUSE_AFTER_MS) return null;
  return idleMs >= LIVE_SLOW_AFTER_MS ? LIVE_SLOW_CHECK_MS : LIVE_CHECK_MS;
}

/** The wait before the next timed check: `checkDelay`, then `keepAlive`; while pushes arrive, at least LIVE_PUSHED_CHECK_MS. */
export function nextCheckDelay(idleMs: number, keepAlive: number | undefined, pushed: boolean): number | null {
  const delay = checkDelay(idleMs) ?? keepAlive ?? null;
  return delay !== null && pushed ? Math.max(delay, LIVE_PUSHED_CHECK_MS) : delay;
}
