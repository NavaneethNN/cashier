import "server-only";
import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { loginAttempts } from "@/db/schema";

/**
 * Fixed-window login throttling stored in Postgres, so it holds across
 * serverless instances. Three buckets per attempt:
 *  - ip+username: 5 failures / 15 min → 15 min lock (stops a single guesser)
 *  - username:   20 failures / 15 min → 15 min lock (stops distributed guessing)
 *  - ip:         30 failures / 15 min → 15 min lock (stops one device trying
 *    many Staff IDs — PINs are only 4 digits)
 */
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;

type Bucket = { key: string; limit: number };

export function loginBuckets(ip: string, username: string): Bucket[] {
  return [
    { key: `ip:${ip}|u:${username}`, limit: 5 },
    { key: `u:${username}`, limit: 20 },
    { key: `ip:${ip}`, limit: 30 },
  ];
}

/**
 * Buckets for choosing a PIN at first sign-in. Every request counts (the PIN is saved
 * only on the last one), keyed like sign-in for this Staff ID, but with a separate,
 * larger per-IP bucket: many people choosing their PIN on the shop's one connection
 * (after "Reset all PINs") must not lock sign-in for everyone else on it.
 */
export function pinSetupBuckets(ip: string, username: string): Bucket[] {
  return [
    { key: `ip:${ip}|u:${username}`, limit: 5 },
    { key: `u:${username}`, limit: 20 },
    { key: `setup-ip:${ip}`, limit: 120 },
  ];
}

/**
 * Checking a Staff ID before the PIN (it shows the person's first name): every
 * lookup counts, per IP, so names can't be collected by trying every ID. Large
 * enough for a whole shift signing in on the shop's one connection.
 */
export function staffLookupBuckets(ip: string): Bucket[] {
  return [{ key: `lookup-ip:${ip}`, limit: 100 }];
}

/** Returns seconds until the caller may retry, or 0 when allowed. */
export async function retryAfterSeconds(buckets: Bucket[]): Promise<number> {
  const rows = await db
    .select({ lockedUntil: loginAttempts.lockedUntil })
    .from(loginAttempts)
    .where(inArray(loginAttempts.key, buckets.map((b) => b.key)));
  const now = Date.now();
  const until = Math.max(0, ...rows.map((r) => r.lockedUntil?.getTime() ?? 0));
  return until > now ? Math.ceil((until - now) / 1000) : 0;
}

export async function recordFailure(buckets: Bucket[]): Promise<void> {
  const windowStart = new Date(Date.now() - WINDOW_MS).toISOString();
  const lockUntil = new Date(Date.now() + LOCK_MS).toISOString();
  await Promise.all(
    buckets.map(({ key, limit }) =>
      db
        .insert(loginAttempts)
        .values({ key, attempts: 1, windowStart: new Date() })
        .onConflictDoUpdate({
          target: loginAttempts.key,
          set: {
            attempts: sql`CASE WHEN ${loginAttempts.windowStart} < ${windowStart}::timestamptz THEN 1 ELSE ${loginAttempts.attempts} + 1 END`,
            windowStart: sql`CASE WHEN ${loginAttempts.windowStart} < ${windowStart}::timestamptz THEN now() ELSE ${loginAttempts.windowStart} END`,
            lockedUntil: sql`CASE WHEN ${loginAttempts.windowStart} >= ${windowStart}::timestamptz AND ${loginAttempts.attempts} + 1 >= ${limit} THEN ${lockUntil}::timestamptz ELSE ${loginAttempts.lockedUntil} END`,
          },
        }),
    ),
  );
}

/**
 * After a successful sign-in, reset only the ip+username bucket; the
 * username-wide bucket keeps counting so distributed guessing still locks.
 */
export async function clearFailures(buckets: Bucket[]): Promise<void> {
  await db.delete(loginAttempts).where(inArray(loginAttempts.key, [buckets[0].key]));
}
