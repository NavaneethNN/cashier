"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { atomic, db } from "@kg/db";
import { qrPushSubscriptions } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditStatement } from "@kg/core/audit";
import { assertSession } from "@/lib/auth/dal";
import { assertChangesOrders } from "@/lib/auth/qr";
import { getVapid } from "@kg/qr/alerts";

/** The public key a phone needs to turn alerts on (made on first use). */
export async function qrAlertKey(): Promise<ActionResult<{ publicKey: string }>> {
  return runAction(async () => {
    await assertChangesOrders();
    const vapid = await getVapid(true);
    if (!vapid) throw new Error("No Web Push key.");
    return { ok: true, data: { publicKey: vapid.publicKey } };
  });
}

const subSchema = z.object({
  endpoint: z.string().url().max(1000).startsWith("https://"),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});

/** Turns QR order alerts on for this phone. */
export async function subscribeQrAlerts(input: z.input<typeof subSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const { session } = await assertChangesOrders();
    const r = subSchema.safeParse(input);
    if (!r.success) throw new UserError("This phone's browser can't take alerts.");
    const values = { userId: session.userId, endpoint: r.data.endpoint, p256dh: r.data.keys.p256dh, auth: r.data.keys.auth };
    await atomic([
      db.insert(qrPushSubscriptions).values(values).onConflictDoUpdate({ target: qrPushSubscriptions.endpoint, set: values }),
      auditStatement({ userId: session.userId, action: "QR_PUSH_SUBSCRIBED", entityType: "user", entityId: session.userId }),
    ]);
    return { ok: true, message: "Alerts are on for this phone." };
  });
}

/** Turns QR order alerts off for this phone: anyone their own, also after losing the permission. */
export async function unsubscribeQrAlerts(input: { endpoint: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSession();
    await db
      .delete(qrPushSubscriptions)
      .where(and(eq(qrPushSubscriptions.endpoint, String(input.endpoint).slice(0, 1000)), eq(qrPushSubscriptions.userId, session.userId)));
    return { ok: true, message: "Alerts are off for this phone." };
  });
}
