import "server-only";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@kg/db";
import { appSettings, qrPushSubscriptions, roles, users } from "@kg/db/schema";
import { isTestMode } from "@kg/core/test-mode";
import { personOrderSections } from "./routing";
import { orderSectionsFinder } from "./section-people";
import { open, seal } from "./secret-box";
import { generateVapidKeys, sendPush, type Vapid } from "./web-push";

/*
 * QR order alerts on staff phones (Web Push): a new order for the section that makes it, an order
 * the other sections finished, for the section that delivers it, and cash to give back, for the
 * office. Only to people whose role has Edit on Orders and who turned alerts on on their phone (the
 * Orders page); signing out turns them off there. Sending is best effort and never holds up an order.
 */

const VAPID_KEY = "qr_push_vapid";

/**
 * Who sends the alerts, which push services want to be able to reach: PUSH_CONTACT (an email or
 * https address) when set, else the staff app's own address. Apple refuses made-up ones.
 */
function subject(): string {
  const contact = process.env.PUSH_CONTACT?.trim();
  if (contact) return /^https:\/\//.test(contact) ? contact : `mailto:${contact.replace(/^mailto:/, "")}`;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return host ? `https://${host}` : "https://localhost";
}

/** The app's Web Push key pair, made on first use; the private key is kept encrypted. */
export async function getVapid(create = false): Promise<Vapid | null> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, VAPID_KEY));
  const v = row?.value as { publicKey?: string; privateKeyEnc?: string } | undefined;
  if (v?.publicKey && v.privateKeyEnc) {
    try {
      return { publicKey: v.publicKey, privateKey: open(v.privateKeyEnc), subject: subject() };
    } catch {
      if (!create) return null;
    }
  }
  if (!create) return null;
  const keys = generateVapidKeys();
  const value = { publicKey: keys.publicKey, privateKeyEnc: seal(keys.privateKey) };
  await db
    .insert(appSettings)
    .values({ key: VAPID_KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  return { ...keys, subject: subject() };
}

export type AlertKind = "new" | "ready";
type Target = { id: string; userId: string; endpoint: string; p256dh: string; auth: string; office: boolean; sections: string[] };
type Message = { title: string; body: string; url: string; tag: string };

/** Phones with alerts on, of people who may still sign in and who may change orders (their role, or their own permissions). */
async function phones(): Promise<Target[]> {
  const rows = await db
    .select({
      id: qrPushSubscriptions.id,
      userId: qrPushSubscriptions.userId,
      endpoint: qrPushSubscriptions.endpoint,
      p256dh: qrPushSubscriptions.p256dh,
      auth: qrPushSubscriptions.auth,
      isSuper: roles.isSuper,
      onRoster: roles.onRoster,
      permissions: roles.permissions,
      changes: users.accessChanges,
    })
    .from(qrPushSubscriptions)
    .innerJoin(users, eq(users.id, qrPushSubscriptions.userId))
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(
      and(
        eq(users.isActive, true),
        or(eq(roles.isSuper, true), sql`coalesce(${users.accessChanges}->'permissions'->>'qr_orders', ${roles.permissions}->>'qr_orders') = 'EDIT'`),
      ),
    );
  return rows.map(({ isSuper, onRoster, permissions, changes, ...phone }) => {
    const sections = isSuper ? [] : personOrderSections(permissions, changes);
    return { ...phone, sections, office: isSuper || (!onRoster && sections.length === 0) };
  });
}

async function send(targets: readonly Target[], vapid: Vapid, message: Message): Promise<void> {
  const payload = JSON.stringify({ ...message, body: message.body.slice(0, 180) });
  const gone: string[] = [];
  await Promise.all(
    targets.map(async (t) => {
      try {
        const status = await sendPush(t, payload, vapid, 900);
        if (status === 404 || status === 410) gone.push(t.id);
      } catch {
        // A phone that can't be reached now is tried again with the next alert.
      }
    }),
  );
  if (gone.length) await db.delete(qrPushSubscriptions).where(inArray(qrPushSubscriptions.id, gone));
}

/**
 * Sends a QR order alert to the phones of the people in the order's section today, and of the
 * office. A role tied to sections hears only of those. Floor staff with no section today, or a week off, get none.
 */
export async function notifyStaff(kind: AlertKind, order: { number: number; where: string; items: string; sectionId?: string | null }): Promise<void> {
  try {
    const [vapid, all] = await Promise.all([getVapid(), phones()]);
    if (!vapid || all.length === 0) return;
    const [today, test] = await Promise.all([orderSectionsFinder(), isTestMode()]);
    const onDuty = all.filter((t) => t.office || today(t.userId, t.sections).length > 0);
    const near = onDuty.filter((t) => t.office || !order.sectionId || today(t.userId, t.sections).includes(order.sectionId));
    // Test mode lifts the roster, not what someone is tied to. Nobody of that section with alerts on: everyone on duty hears of it.
    const targets = test ? all.filter((t) => t.sections.length === 0 || near.includes(t)) : near.length ? near : onDuty.filter((t) => t.sections.length === 0);
    await send(targets, vapid, {
      title: kind === "new" ? `New QR order #${order.number}` : `Order #${order.number}: ready to pick up`,
      body: [order.where, order.items].filter(Boolean).join(" · "),
      url: "/staff/orders",
      tag: `qr-${order.number}`,
    });
  } catch (error) {
    console.error("[qr] alert failed", error instanceof Error ? error.name : "");
  }
}

/** Sends something only the office deals with, like cash to give back. */
export async function notifyOffice(message: Message): Promise<void> {
  try {
    const [vapid, all] = await Promise.all([getVapid(), phones()]);
    const targets = all.filter((t) => t.office);
    if (vapid && targets.length) await send(targets, vapid, message);
  } catch (error) {
    console.error("[qr] alert failed", error instanceof Error ? error.name : "");
  }
}
