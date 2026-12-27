"use client";

import { useLiveVersion } from "@kg/ui/hooks/use-live-version";

/**
 * Keeps a QR order screen up to date cheaply: asks for a short stamp every few seconds (every
 * `quietMs` after a while with no change) and reloads the page only when it changes.
 */
export function QrLive({ version, quietMs = 8000 }: { version: string; quietMs?: number }) {
  useLiveVersion({ url: "/api/qr/live", version, keepAlive: quietMs });
  return null;
}
