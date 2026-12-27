import "server-only";
import { eq, inArray, or } from "drizzle-orm";
import { db } from "@kg/db";
import { appSettings, qrPushSubscriptions, roles, users } from "@kg/db/schema";
import { sectionsToday } from "./section-people";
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

/**
 * Sends a QR order alert to the phones of people whose role does that work and who are in the
 * order's section today, or in no section (the office, people off the roster). When that is
 * nobody, everyone whose role does the work gets it.
 */
export async function notifyStaff(kind: AlertKind, order: { number: number; where: string; items: string; sectionId?: string | null }): Promise<void> {
  try {
    const vapid = await getVapid();
    if (!vapid) return;
    const switchOn = kind === "new" ? roles.preparesOrders : or(roles.handsOverOrders, roles.takesQrPayments);
    const everyone = await db
      .select({ id: qrPushSubscriptions.id, userId: qrPushSubscriptions.userId, endpoint: qrPushSubscriptions.endpoint, p256dh: qrPushSubscriptions.p256dh, auth: qrPushSubscriptions.auth })
      .from(qrPushSubscriptions)
      .innerJoin(users, eq(users.id, qrPushSubscriptions.userId))
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(or(eq(roles.isSuper, true), switchOn));
    if (everyone.length === 0) return;
    const today = order.sectionId ? await sectionsToday() : null;
    const near = today ? everyone.filter((t) => today.get(t.userId)?.includes(order.sectionId!) ?? true) : everyone;
    const targets = near.length ? near : everyone;
    const payload = JSON.stringify(
      kind === "new"
        ? { title: `New QR order #${order.number}`, body: [order.where, order.items].filter(Boolean).join(" · ").slice(0, 180), url: "/staff/kitchen", tag: `qr-${order.number}` }
        : { title: `QR order #${order.number} is ready`, body: [order.where, order.items].filter(Boolean).join(" · ").slice(0, 180) || "Ready to hand over.", url: "/staff/orders", tag: `qr-${order.number}` },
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
