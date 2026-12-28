import "server-only";
import { listenLive } from "@kg/db/live";

/** How long one stream stays open; the browser then opens the next one by itself (under Vercel's 300 s limit). */
export const LIVE_STREAM_MS = 240_000;
/** A comment line now and then, so proxies and phones don't close a quiet connection. */
const HEARTBEAT_MS = 20_000;

const encoder = new TextEncoder();

/**
 * A Server-Sent Events stream of push updates for one screen (see packages/db/src/live.ts and
 * useLiveVersion's `stream`). Events, each only a nudge:
 * - `ready`: pushes are arriving; the screen may check less often by timer.
 * - `down`: pushes stopped for now (the database connection dropped); the screen checks by timer.
 * - `change`: something this screen shows changed (`accept` says which messages count); check now.
 */
export function liveStream(signal: AbortSignal, accept: (payload: string) => boolean): Response {
  let cleanup = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          close();
        }
      };
      const close = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try {
          controller.close();
        } catch {
          // Already closed by the browser going away.
        }
      };
      send("retry: 2000\n\n");
      const stop = listenLive({
        onMessage: (payload) => {
          if (payload === "*" || accept(payload)) send("event: change\ndata: 1\n\n");
        },
        onState: (up) => send(`event: ${up ? "ready" : "down"}\ndata: 1\n\n`),
      });
      const beat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
      const end = setTimeout(close, LIVE_STREAM_MS);
      signal.addEventListener("abort", close);
      cleanup = () => {
        stop();
        clearInterval(beat);
        clearTimeout(end);
        signal.removeEventListener("abort", close);
      };
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-cache, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
