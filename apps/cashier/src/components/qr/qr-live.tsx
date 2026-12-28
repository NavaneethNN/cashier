"use client";

import { useLiveVersion } from "@kg/ui/hooks/use-live-version";

/**
 * Keeps a QR order screen up to date cheaply: the server tells it the moment an order changes (push
 * updates, /api/qr/live/stream), then it asks for a short stamp and reloads the page only when it
 * changed. If pushes stop, it asks every few seconds (every `quietMs` after a while with no change)
 * as before. With `background` it goes on in a tab behind another one, so new orders still ring
 * and print.
 */
export function QrLive({ version, quietMs = 8000, background = false }: { version: string; quietMs?: number; background?: boolean }) {
  useLiveVersion({ url: "/api/qr/live", stream: "/api/qr/live/stream", version, keepAlive: quietMs, whileHidden: background });
  return null;
}
