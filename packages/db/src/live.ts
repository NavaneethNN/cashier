import "server-only";
import { Client } from "@neondatabase/serverless";

/**
 * Push updates from the database (migration 0044_live_notify): a trigger sends a NOTIFY on the
 * `kg_live` channel when a QR order, a cash refund, an Interval Mode run or the QR setting changes, and this module
 * passes it on to the open live streams (packages/qr/src/live-stream.ts) of this server instance.
 *
 * One LISTEN connection per server instance, shared by every stream it serves, opened when the
 * first stream starts and closed a little after the last one ends, so the database can still go
 * to sleep when no screen is open. LISTEN needs a session that stays open, which the pooler
 * doesn't keep, so it connects to the database directly (DATABASE_URL_UNPOOLED, or DATABASE_URL
 * without "-pooler"). When the connection drops it tries again, and tells the streams it is down
 * and back, so screens check by timer meanwhile and catch up once it is back.
 */

export const LIVE_CHANNEL = "kg_live";

/** A message: "order:<id>", "board", or "*" (messages may have been missed: everyone checks). */
export type LiveListener = {
  onMessage: (payload: string) => void;
  /** Whether pushes are arriving now; called at once with the current state. */
  onState: (up: boolean) => void;
};

/** The database's direct address (no pooler), for a session that stays open. */
export function directUrl(url: string): string {
  const u = new URL(url);
  u.hostname = u.hostname.replace("-pooler.", ".");
  return u.toString();
}

const CLOSE_AFTER_MS = 30_000;
const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000];

const listeners = new Set<LiveListener>();
let client: Client | null = null;
let up = false;
let connecting = false;
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
/** Pushes were up before and dropped: on the way back everyone checks for what was missed. */
let missed = false;

function each(fn: (l: LiveListener) => void) {
  for (const l of listeners) {
    try {
      fn(l);
    } catch {
      // One stream's error must not stop the others.
    }
  }
}

function setUp(next: boolean) {
  if (up === next) return;
  up = next;
  each((l) => l.onState(next));
}

function drop(c: Client) {
  if (client !== c) return;
  client = null;
  c.removeAllListeners();
  c.on("error", () => {});
  void c.end().catch(() => {});
  if (up) missed = true;
  setUp(false);
  if (listeners.size > 0) retry();
}

function retry() {
  clearTimeout(retryTimer);
  const wait = RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)];
  attempt += 1;
  retryTimer = setTimeout(() => void connect(), wait);
}

async function connect() {
  if (client || connecting || listeners.size === 0) return;
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) return;
  connecting = true;
  const c = new Client({ connectionString: process.env.DATABASE_URL_UNPOOLED ? url : directUrl(url) });
  c.on("error", () => drop(c));
  c.on("end", () => drop(c));
  c.on("notification", (msg) => {
    if (msg.channel === LIVE_CHANNEL) each((l) => l.onMessage(msg.payload ?? "*"));
  });
  try {
    client = c;
    await c.connect();
    await c.query(`LISTEN ${LIVE_CHANNEL}`);
    // Without the trigger (migration 0044 not applied yet) nothing would ever arrive: stay "down",
    // so the screens keep checking by timer, and look again later.
    const found = await c.query<{ ok: boolean }>("SELECT to_regprocedure('public.kg_live_notify()') IS NOT NULL AS ok");
    if (!found.rows[0]?.ok) throw new Error("kg_live_notify trigger missing");
    if (client !== c) return;
    attempt = 0;
    if (listeners.size === 0) return closeSoon();
    setUp(true);
    if (missed) {
      missed = false;
      each((l) => l.onMessage("*"));
    }
  } catch {
    drop(c);
  } finally {
    connecting = false;
  }
}

function closeSoon() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (listeners.size > 0 || !client) return;
    const c = client;
    client = null;
    up = false;
    missed = false;
    clearTimeout(retryTimer);
    c.removeAllListeners();
    c.on("error", () => {});
    void c.end().catch(() => {});
  }, CLOSE_AFTER_MS);
}

/** Receives the pushes until the returned function is called. */
export function listenLive(listener: LiveListener): () => void {
  listeners.add(listener);
  clearTimeout(idleTimer);
  listener.onState(up);
  if (!client && !connecting) {
    attempt = 0;
    void connect();
  }
  return () => {
    if (!listeners.delete(listener)) return;
    if (listeners.size === 0) {
      clearTimeout(retryTimer);
      closeSoon();
    }
  };
}
