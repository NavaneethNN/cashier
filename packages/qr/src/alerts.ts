import "server-only";
import { eq, inArray, or } from "drizzle-orm";
import { db } from "@kg/db";
import { appSettings, qrPushSubscriptions, roles, users } from "@kg/db/schema";
import { open, seal } from "./secret-box";
import { generateVapidKeys, sendPush, type Vapid } from "./web-push";

/*
 * QR order alerts on staff phones (Web Push): a new order for people who prepare orders, a ready
 * order for people who hand them over. Each person turns alerts on on their own phone from the
 * Kitchen display or QR orders page. Sending is best effort and never holds up an order.
 */

const VAPID_KEY = "qr_push_vapid";
const SUBJECT = "mailto:alerts@kgcinemas.invalid";

/** The app's Web Push key pair, made on first use; the private key is kept encrypted. */
export async function getVapid(create = false): Promise<Vapid | null> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, VAPID_KEY));
  const v = row?.value as { publicKey?: string; privateKeyEnc?: string } | undefined;
  if (v?.publicKey && v.privateKeyEnc) {
    try {
      return { publicKey: v.publicKey, privateKey: open(v.privateKeyEnc), subject: SUBJECT };
    } catch {
      if (!create) return null;
    }
  }
  if (!create) return null;
  const keys = generateVapidKeys();
  const value = { publicKey: keys.publicKey, privateKeyEnc: seal(keys.privateKey) };
  await db.insert(appSettings).values({ key: VAPID_KEY, value }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  return { ...keys, subject: SUBJECT };
}

export type AlertKind = "new" | "ready";

/** Sends a QR order alert to the phones of everyone whose role does that work. */
export async function notifyStaff(kind: AlertKind, order: { number: number; where: string; items: string }): Promise<void> {
  try {
    const vapid = await getVapid();
    if (!vapid) return;
    const switchOn = kind === "new" ? roles.preparesOrders : or(roles.handsOverOrders, roles.takesQrPayments);
    const targets = await db
      .select({ id: qrPushSubscriptions.id, endpoint: qrPushSubscriptions.endpoint, p256dh: qrPushSubscriptions.p256dh, auth: qrPushSubscriptions.auth })
      .from(qrPushSubscriptions)
      .innerJoin(users, eq(users.id, qrPushSubscriptions.userId))
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(or(eq(roles.isSuper, true), switchOn));
    if (targets.length === 0) return;
    const payload = JSON.stringify(
      kind === "new"
        ? { title: `New QR order #${order.number}`, body: [order.where, order.items].filter(Boolean).join(" · ").slice(0, 180), url: "/staff/kitchen", tag: `qr-${order.number}` }
        : { title: `QR order #${order.number} is ready`, body: "Ready to hand over.", url: "/staff/orders", tag: `qr-${order.number}` },
    );
    const gone: string[] = [];
    await Promise.all(
      targets.map(async (t) => {
        try {
          const status = await sendPush(t, payload, vapid, 900);
          if (status === 404 || status === 410) gone.push(t.id);
        } catch {
          // A phone that can't be reached now is tried again with the next order.
        }
      }),
    );
    if (gone.length) await db.delete(qrPushSubscriptions).where(inArray(qrPushSubscriptions.id, gone));
  } catch (error) {
    console.error("[qr] alert failed", error);
  }
}
