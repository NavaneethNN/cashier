import "server-only";
import { neon, Pool } from "@neondatabase/serverless";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle as drizzleHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzleWs } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not set");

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
