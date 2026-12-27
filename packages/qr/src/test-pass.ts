import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { type DataTables, REAL_TABLES, TEST_TABLES } from "@kg/db/schema";
import { isTestMode } from "@kg/core/test-mode";
import { secretKey } from "./secret-box";

/*
 * Test orders. While test mode is on, guests see that ordering is closed; staff open a screen's
 * page from the staff app with a signed pass in its address (`?test=`), and only that page places
 * orders, in test mode's tables. The ordering app has no sign-in, so the pass is how it knows.
 */

const HOURS = 12;
const sign = (until: string) => createHmac("sha256", secretKey()).update(`qr-test-pass:${until}`).digest("base64url");

/** A pass for the next 12 hours. */
export function makeTestPass(now = Date.now()): string {
  const until = Math.floor(now / 1000 + HOURS * 3600).toString(36);
  return `${until}.${sign(until)}`;
}

export function isTestPass(pass: string | null | undefined, now = Date.now()): boolean {
  const [, until, signature] = /^([0-9a-z]{1,10})\.([\w-]{43})$/.exec(pass ?? "") ?? [];
  if (!until || !signature || parseInt(until, 36) * 1000 < now) return false;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(sign(until)));
}

export type GuestAccess = { tables: DataTables; test: boolean } | { closed: "test-on" | "test-over" };

/** Where a guest's order goes: the real tables, test mode's with a pass, or nowhere. */
export async function guestAccess(pass: string | null | undefined): Promise<GuestAccess> {
  if (await isTestMode()) return isTestPass(pass) ? { tables: TEST_TABLES, test: true } : { closed: "test-on" };
  // A test page left open must not start placing real orders once test mode is off.
  return pass ? { closed: "test-over" } : { tables: REAL_TABLES, test: false };
}

export const CLOSED_TEXT = {
  "test-on": "Ordering from your seat isn't open right now. Please visit the counter.",
  "test-over": "Test mode is off or this test link has ended. Open the page again from the staff app, or scan the QR code to order.",
} as const;

/** The real tables, then the test ones: an order or payment is found wherever test mode stood when it was made. */
export const BOTH_TABLES: readonly DataTables[] = [REAL_TABLES, TEST_TABLES];
