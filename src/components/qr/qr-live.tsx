"use client";

import { useLiveVersion } from "@/hooks/use-live-version";

/**
 * Keeps a QR order screen up to date cheaply: asks for a short stamp every few seconds (every
 * `quietMs` after a while with no change) and reloads the page only when it changes.
 */
export function QrLive({ version, order, quietMs = 8000 }: { version: string; order?: { id: string; key: string }; quietMs?: number }) {
  const url = order ? `/api/qr/live?order=${order.id}&k=${encodeURIComponent(order.key)}` : "/api/qr/live";
  useLiveVersion({ url, version, keepAlive: quietMs });
  return null;
}
