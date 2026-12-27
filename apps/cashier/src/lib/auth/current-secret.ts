import "server-only";
import { UserError } from "@kg/core/action";
import { verifyPassword } from "./password";
import { clearFailures, credentialChangeBuckets, recordFailure, retryAfterSeconds } from "./rate-limit";

/**
 * Before someone changes their own PIN or password: checks the current one, throttled per
 * account (5 wrong tries per 15 minutes, 20 per day), so a device left signed in can't be
 * used to try every PIN and learn it.
 */
export async function checkCurrentSecret(
  userId: string,
  secret: string,
  hash: string | null | undefined,
  what: "PIN" | "password",
): Promise<void> {
  const buckets = credentialChangeBuckets(userId);
  const wait = await retryAfterSeconds(buckets);
  if (wait > 0) {
    throw new UserError(`Too many wrong tries. Try again in ${Math.ceil(wait / 60)} minute(s).`, { current: "Too many wrong tries" });
  }
  if (!(await verifyPassword(secret, hash))) {
    await recordFailure(buckets);
    throw new UserError(`Current ${what} is incorrect.`, { current: `Incorrect ${what}` });
  }
  await clearFailures(buckets);
}
