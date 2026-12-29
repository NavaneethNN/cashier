"use client";

import { useLiveVersion } from "@kg/ui/hooks/use-live-version";

/**
 * Keeps the tracker up to date: the server tells it the moment the order changes (push updates,
 * /api/live/stream), then it asks whether the order changed and reloads the page only when it did.
 * If pushes stop, it asks by timer: every 10 s (15 s once quiet), not every 3 s, because in a
 * 3000-guest rush the trackers are most of the app's requests.
 */
const EVERY_MS = 10_000;

export function OrderLive({ id, orderKey, version }: { id: string; orderKey: string; version: string }) {
  const query = `order=${id}&k=${encodeURIComponent(orderKey)}`;
  useLiveVersion({ url: `/api/live?${query}`, stream: `/api/live/stream?${query}`, version, keepAlive: 15_000, every: EVERY_MS });
  return null;
}
