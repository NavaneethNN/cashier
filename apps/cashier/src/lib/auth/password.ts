import "server-only";
import bcrypt from "bcryptjs";
import { BCRYPT_COST } from "./password-policy";

/** A real cost-12 hash of a random string: comparing against it costs the same as a real check. */
const DUMMY_HASH = "$2b$12$wgdGN4TWeehMCRrsxmZJ0.IX81cc2/A2RU0MFKpykofYsxrAA4ciK";

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

/** Constant-time-ish verify: always runs bcrypt, even when the account does not exist. */
export async function verifyPassword(password: string, hash: string | null | undefined): Promise<boolean> {
  const ok = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return ok && Boolean(hash);
}
