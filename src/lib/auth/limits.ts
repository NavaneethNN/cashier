/**
 * Sign-in throttling buckets (pure: no database), applied by `rate-limit.ts`.
 */
/**
 * Fixed-window login throttling stored in Postgres, so it holds across
 * serverless instances. Four buckets per attempt:
 *  - ip+username: 5 failures / 15 min → 15 min lock (stops a single guesser)
 *  - username:   20 failures / 15 min → 15 min lock (stops distributed guessing)
 *  - username:   40 failures / 24 h → 6 h lock, then one try per 6 h until the day's window
 *    ends. PINs are only 4 digits: without a daily cap, guessing from many devices at 20 per
 *    15 min could find a PIN in a few days; with it, it takes months. An admin setting or
 *    resetting the PIN lifts the lock (`clearAccountLocks`).
 *  - ip:         30 failures / 15 min → 15 min lock (stops one device trying
 *    many Staff IDs)
 */
const MINUTE = 60 * 1000;
export const WINDOW_MS = 15 * MINUTE;
export const LOCK_MS = 15 * MINUTE;
const DAY_MS = 24 * 60 * MINUTE;

export type Bucket = { key: string; limit: number; windowMs?: number; lockMs?: number };

/** Buckets keyed by the account alone: they lock it for everyone, so an admin's new PIN lifts them. */
export const accountBuckets = (username: string): Bucket[] => [
  { key: `u:${username}`, limit: 20 },
  { key: `day-u:${username}`, limit: 40, windowMs: DAY_MS, lockMs: 6 * 60 * MINUTE },
];

export function loginBuckets(ip: string, username: string): Bucket[] {
  return [{ key: `ip:${ip}|u:${username}`, limit: 5 }, ...accountBuckets(username), { key: `ip:${ip}`, limit: 30 }];
}

/**
 * Checking one's current PIN or password before changing it (someone signed in on a device
 * left open must not be able to try every PIN there to learn it).
 */
export function credentialChangeBuckets(userId: string): Bucket[] {
  return [
    { key: `change:${userId}`, limit: 5 },
    { key: `day-change:${userId}`, limit: 20, windowMs: DAY_MS, lockMs: 6 * 60 * MINUTE },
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
 * Checking a Staff ID while the PIN is typed: every lookup counts, per IP, so
 * valid IDs can't be collected by trying every one. Large
 * enough for a whole shift signing in on the shop's one connection.
 */
export function staffLookupBuckets(ip: string): Bucket[] {
  return [{ key: `lookup-ip:${ip}`, limit: 100 }];
}

