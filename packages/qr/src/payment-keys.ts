import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@kg/db";
import { qrPaymentSettings, users } from "@kg/db/schema";
import { keyMode } from "./razorpay";
import { open } from "./secret-box";

/** The webhook secret, or null when there is none (it is optional) or it can't be read. */
function openWebhook(enc: string | null): string | null {
  try {
    return enc === null ? null : open(enc) || null;
  } catch {
    return null;
  }
}

/** The Razorpay account's keys, decrypted, for server-side calls only. Null when not set up (or unreadable). */
export async function loadPaymentKeys(): Promise<{ keyId: string; keySecret: string; webhookSecret: string | null } | null> {
  const [row] = await db.select().from(qrPaymentSettings).where(eq(qrPaymentSettings.id, 1));
  if (!row) return null;
  try {
    return { keyId: row.keyId, keySecret: open(row.keySecretEnc), webhookSecret: openWebhook(row.webhookSecretEnc) };
  } catch {
    // Usually a developer's computer on the live site's database: a warning there, not an error screen over every page.
    const say = process.env.NODE_ENV === "development" ? console.warn : console.error;
    say(
      "[qr] The Razorpay keys were saved with another QR_SECRET_KEY (or AUTH_SECRET) than this server has, so guests can't order here. " +
        "Give it the same QR_SECRET_KEY. Don't enter the keys again while another site uses this database: it couldn't read them any more.",
    );
    return null;
  }
}

/** What Admin → Payments shows: never the secrets. */
export async function getPaymentSetup(): Promise<{
  keyId: string;
  mode: "test" | "live";
  updatedAt: Date;
  byName: string | null;
  readable: boolean;
  webhook: boolean;
} | null> {
  const [row] = await db
    .select({
      keyId: qrPaymentSettings.keyId,
      updatedAt: qrPaymentSettings.updatedAt,
      byName: users.fullName,
      enc: qrPaymentSettings.keySecretEnc,
      webhookEnc: qrPaymentSettings.webhookSecretEnc,
    })
    .from(qrPaymentSettings)
    .leftJoin(users, eq(users.id, qrPaymentSettings.updatedBy))
    .where(eq(qrPaymentSettings.id, 1));
  if (!row) return null;
  let readable = true;
  try {
    open(row.enc);
  } catch {
    readable = false;
  }
  return { keyId: row.keyId, mode: keyMode(row.keyId), updatedAt: row.updatedAt, byName: row.byName, readable, webhook: openWebhook(row.webhookEnc) !== null };
}
