import { after } from "node:test";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@kg/db/schema";
import { settled } from "./request";

/*
 * Stands in for @kg/db (packages/db/src/index.ts) with the same exports, on a plain PostgreSQL
 * connection: Neon's driver only talks to Neon. The database is the test file's own (./register.mjs).
 */

// Two pools: code inside a transaction may also read outside it, which must not wait for a free connection.
const connectionString = process.env.DATABASE_URL;
const reads = new Pool({ connectionString, max: 10 });
const writes = new Pool({ connectionString, max: 10 });

export const db = drizzle({ client: reads, schema });

type TestDb = typeof db;
export type Tx = Parameters<Parameters<TestDb["transaction"]>[0]>[0];

const transactions = drizzle({ client: writes, schema });
export const withTransaction = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => transactions.transaction(fn);

type Query = { sql: string; params: unknown[] };

/** Several statements in one transaction, all or nothing. */
export async function atomic(items: BatchItem<"pg">[]): Promise<unknown[]> {
  const client = await writes.connect();
  try {
    await client.query("BEGIN");
    const results: unknown[] = [];
    for (const item of items) {
      // Query builders have toSQL(); raw db.execute(sql`...`) statements have getQuery().
      const statement = item as unknown as { toSQL?(): Query; getQuery?(): Query };
      const { sql, params } = statement.toSQL ? statement.toSQL() : statement.getQuery!();
      results.push(await client.query(sql, params));
    }
    await client.query("COMMIT");
    return results;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

after(async () => {
  try {
    await settled();
  } finally {
    await Promise.all([reads.end(), writes.end()]);
  }
});
