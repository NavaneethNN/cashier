"use client";

import { useLiveVersion } from "@kg/ui/hooks/use-live-version";

/**
 * Keeps the tracker up to date: asks whether the order changed, and reloads the page only when it did.
 * Every 10 s (15 s once quiet), not every 3 s: in a 3000-guest rush the trackers are most of the app's requests.
 */
const EVERY_MS = 10_000;

export function OrderLive({ id, orderKey, version }: { id: string; orderKey: string; version: string }) {
  useLiveVersion({ url: `/api/live?order=${id}&k=${encodeURIComponent(orderKey)}`, version, keepAlive: 15_000, every: EVERY_MS });
  return null;
}
