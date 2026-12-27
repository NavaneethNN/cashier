"use client";

import { useLiveVersion } from "@kg/ui/hooks/use-live-version";

/** Keeps the tracker up to date: asks whether the order changed, and reloads the page only when it did. */
export function OrderLive({ id, orderKey, version }: { id: string; orderKey: string; version: string }) {
  useLiveVersion({ url: `/api/live?order=${id}&k=${encodeURIComponent(orderKey)}`, version, keepAlive: 15_000 });
  return null;
}
