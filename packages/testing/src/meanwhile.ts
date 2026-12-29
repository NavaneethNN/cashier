import { sql } from "drizzle-orm";
import { db, type Tx, withTransaction } from "@kg/db";

/**
 * Someone starts `action` while another person's `change` is saved but not finished: the action
 * reads the old state, then has to wait. Exact, where starting both at once depends on luck.
 */
export async function meanwhile<T>(change: (tx: Tx) => Promise<unknown>, action: () => Promise<T>): Promise<T> {
  let running!: Promise<T>;
  await withTransaction(async (tx) => {
    await change(tx);
    running = action();
    running.catch(() => {});
    await waitsForLock();
  });
  return running;
}

async function waitsForLock(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const { rows } = await db.execute(sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' limit 1`);
    if (rows.length) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("The action didn't wait for the other person's change.");
}
