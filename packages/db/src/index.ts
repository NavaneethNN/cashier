import "server-only";
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle as drizzleHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzleWs } from "drizzle-orm/neon-serverless";
import { Agent, fetch as undiciFetch } from "undici";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not set");

/**
 * Queries go over one kept-alive HTTP/2 connection. With Node's default fetch
 * most queries paid for a new TCP + TLS connection (about 2 s each when the
 * database is far away), so pages sat on their loading placeholders for
 * seconds; over a warm HTTP/2 connection a query costs one round trip, and
 * parallel queries share it.
 */
const agent = new Agent({ allowH2: true, keepAliveTimeout: 60_000, keepAliveMaxTimeout: 300_000 });
neonConfig.fetchFunction = (input: string, init?: Parameters<typeof undiciFetch>[1]) =>
  undiciFetch(input, { ...init, dispatcher: agent });

/**
 * Stateless HTTP driver: one round trip per query, no connection to manage.
 * Used for all reads and single-statement writes.
 */
export const db = drizzleHttp({ client: neon(connectionString), schema });

/**
 * Runs several statements in ONE HTTP round trip, inside a single
 * transaction: if any statement fails, none of them are applied.
 * Preferred for writes that need atomicity but no logic between statements.
 */
export function atomic(items: BatchItem<"pg">[]) {
  if (items.length === 0) return Promise.resolve([] as unknown[]);
  return db.batch(items as [BatchItem<"pg">, ...BatchItem<"pg">[]]) as Promise<unknown[]>;
}

type WsDb = ReturnType<typeof drizzleWs<typeof schema>>;
export type Tx = Parameters<Parameters<WsDb["transaction"]>[0]>[0];

/**
 * Runs `fn` inside an interactive transaction (for row locks and logic
 * between statements) over a short-lived WebSocket
 * connection. The pool is created and closed per call, which is the safe
 * pattern for serverless functions.
 */
export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString, max: 1 });
  try {
    return await drizzleWs({ client: pool, schema }).transaction(fn);
  } finally {
    await pool.end();
  }
}
