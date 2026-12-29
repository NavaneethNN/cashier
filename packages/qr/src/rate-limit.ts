import "server-only";
import { lt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { after } from "next/server";
import { db } from "@kg/db";
import { qrRateLimits } from "@kg/db/schema";

/* Fixed-window limits on what anyone can do without signing in, kept in the database so every server counts together. */

/** Vercel sets this header itself, so a guest can't make up an address. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim().slice(0, 64);
}

/** Now and then (about one checkout in 50), clears rate-limit rows whose window ended long ago, so the table stays small. */
export function tidyRateLimits() {
  if (Math.random() < 0.02)
    after(() =>
      db
        .delete(qrRateLimits)
        .where(lt(qrRateLimits.windowStart, sql`now() - interval '1 hour'`))
        .then(() => undefined),
    );
}

/** Counts a hit in a fixed window; true while under the limit. */
export async function underLimit(key: string, max: number, windowMinutes: number): Promise<boolean> {
  const expired = sql`${qrRateLimits.windowStart} < now() - make_interval(mins => ${windowMinutes})`;
  const [row] = await db
    .insert(qrRateLimits)
    .values({ key, hits: 1 })
    .onConflictDoUpdate({
      target: qrRateLimits.key,
      set: {
        hits: sql`case when ${expired} then 1 else ${qrRateLimits.hits} + 1 end`,
        windowStart: sql`case when ${expired} then now() else ${qrRateLimits.windowStart} end`,
      },
    })
    .returning({ hits: qrRateLimits.hits });
  return (row?.hits ?? 0) <= max;
}
