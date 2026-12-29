import "server-only";
import { inArray, sql } from "drizzle-orm";
import { db } from "@kg/db";
import { loginAttempts } from "@kg/db/schema";
import { accountBuckets, type Bucket, LOCK_MS, WINDOW_MS } from "./limits";

export { credentialChangeBuckets, loginBuckets, pinSetupBuckets, staffLookupBuckets, type Bucket } from "./limits";

/** Returns seconds until the caller may retry, or 0 when allowed. */
export async function retryAfterSeconds(buckets: Bucket[]): Promise<number> {
  const rows = await db
    .select({ lockedUntil: loginAttempts.lockedUntil })
    .from(loginAttempts)
    .where(
      inArray(
        loginAttempts.key,
        buckets.map((b) => b.key),
      ),
    );
  const now = Date.now();
  const until = Math.max(0, ...rows.map((r) => r.lockedUntil?.getTime() ?? 0));
  return until > now ? Math.ceil((until - now) / 1000) : 0;
}

export async function recordFailure(buckets: Bucket[]): Promise<void> {
  await Promise.all(
    buckets.map(({ key, limit, windowMs = WINDOW_MS, lockMs = LOCK_MS }) => {
      const windowStart = new Date(Date.now() - windowMs).toISOString();
      const lockUntil = new Date(Date.now() + lockMs).toISOString();
      return db
        .insert(loginAttempts)
        .values({ key, attempts: 1, windowStart: new Date() })
        .onConflictDoUpdate({
          target: loginAttempts.key,
          set: {
            attempts: sql`CASE WHEN ${loginAttempts.windowStart} < ${windowStart}::timestamptz THEN 1 ELSE ${loginAttempts.attempts} + 1 END`,
            windowStart: sql`CASE WHEN ${loginAttempts.windowStart} < ${windowStart}::timestamptz THEN now() ELSE ${loginAttempts.windowStart} END`,
            lockedUntil: sql`CASE WHEN ${loginAttempts.windowStart} >= ${windowStart}::timestamptz AND ${loginAttempts.attempts} + 1 >= ${limit} THEN ${lockUntil}::timestamptz ELSE ${loginAttempts.lockedUntil} END`,
          },
        });
    }),
  );
}

/**
 * After a successful sign-in, reset only the ip+username bucket; the
 * username-wide bucket keeps counting so distributed guessing still locks.
 */
export async function clearFailures(buckets: Bucket[]): Promise<void> {
  await db.delete(loginAttempts).where(inArray(loginAttempts.key, [buckets[0].key]));
}

/** An admin gave the account a new PIN (or reset it): its sign-in locks no longer apply. */
export async function clearAccountLocks(usernames: string[]): Promise<void> {
  if (usernames.length === 0) return;
  await db.delete(loginAttempts).where(
    inArray(
      loginAttempts.key,
      usernames.flatMap((u) => accountBuckets(u).map((b) => b.key)),
    ),
  );
}
