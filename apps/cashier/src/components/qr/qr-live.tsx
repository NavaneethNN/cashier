"use client";

import { useLiveVersion } from "@kg/ui/hooks/use-live-version";

/**
 * Keeps a QR order screen up to date cheaply: asks for a short stamp every few seconds (every
 * `quietMs` after a while with no change) and reloads the page only when it changes. With
 * `background` it goes on in a tab behind another one, so new orders still ring and print.
 */
export function QrLive({ version, quietMs = 8000, background = false }: { version: string; quietMs?: number; background?: boolean }) {
  useLiveVersion({ url: "/api/qr/live", version, keepAlive: quietMs, whileHidden: background });
  return null;
}
