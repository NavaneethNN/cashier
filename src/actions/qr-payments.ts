"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@/db";
import { qrPaymentSettings } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { auditStatement } from "@/lib/audit";
import { assertSuper } from "@/lib/auth/dal";
import { getQrSetting, qrSettingWrite } from "@/lib/data/qr-setting";
import { QrInputError } from "@/lib/qr/errors";
import { getOnlinePayments } from "@/lib/qr/orders";
import { loadPaymentKeys } from "@/lib/qr/payment-keys";
import { checkRazorpayKeys, KEY_ID, keyMode } from "@/lib/qr/razorpay";
import { compareSettlement, parseSettlementCsv, type SettlementResult } from "@/lib/qr/settlement";
import { seal } from "@/lib/qr/secret-box";
import { fieldErrorsOf } from "@/lib/validation";

/*
 * Admin → Payments (super admins only): the Razorpay account for online payments, turning online
 * payment on or off, and checking Razorpay's settlement report.
 */

function parsed<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(r.error));
  return r.data;
}

const done = (message: string): ActionResult => {
  refresh();
  return { ok: true, message };
};

const keysSchema = z.object({
  keyId: z.string().trim().regex(KEY_ID, "Starts with rzp_live_ or rzp_test_"),
  keySecret: z.string().trim().min(8, "Paste the key secret from Razorpay").max(100, "Too long"),
  webhookSecret: z.string().trim().min(8, "At least 8 characters").max(100, "Too long"),
});

/** Saves the Razorpay keys after Razorpay accepts them. The secrets are stored encrypted and never shown again. */
export async function saveRazorpayKeys(input: z.input<typeof keysSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const v = parsed(keysSchema, input);
    try {
      await checkRazorpayKeys({ keyId: v.keyId, keySecret: v.keySecret });
    } catch (e) {
      if (e instanceof QrInputError) throw new UserError(e.message, { keySecret: "Not accepted by Razorpay" });
      throw new UserError("Couldn't reach Razorpay to check the keys. Try again in a minute.");
    }
    const values = { keyId: v.keyId, keySecretEnc: seal(v.keySecret), webhookSecretEnc: seal(v.webhookSecret), updatedBy: session.userId, updatedAt: new Date() };
    await atomic([
      db.insert(qrPaymentSettings).values({ id: 1, ...values }).onConflictDoUpdate({ target: qrPaymentSettings.id, set: values }),
      auditStatement({ userId: session.userId, action: "QR_PAYMENT_KEYS_SAVED", entityType: "settings", entityId: "qr_payment_settings", newValue: { keyId: v.keyId, mode: keyMode(v.keyId) } }),
    ]);
    return done(`Razorpay ${keyMode(v.keyId) === "live" ? "live" : "test"} keys saved.`);
  });
}

/** Removes the keys and turns online payment off (guests then pay at the counter, if that is on). */
export async function removeRazorpayKeys(): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const current = await getQrSetting();
    await atomic([
      db.delete(qrPaymentSettings).where(eq(qrPaymentSettings.id, 1)),
      auditStatement({ userId: session.userId, action: "QR_PAYMENT_KEYS_REMOVED", entityType: "settings", entityId: "qr_payment_settings" }),
      ...qrSettingWrite(current, { onlinePayments: false, guestsCanOrder: current.guestsCanOrder && current.counterPayments }, session, "QR_PAYMENTS_SET", {
        oldValue: { onlinePayments: current.onlinePayments },
        newValue: { onlinePayments: false },
      }),
    ]);
    return done("Razorpay keys removed. Online payment is off.");
  });
}

/** Turns online payment on (needs working keys) or off. */
export async function setOnlinePayments(input: { enabled: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const { enabled } = parsed(z.object({ enabled: z.boolean() }), input);
    const current = await getQrSetting();
    if (!current.enabled) throw new UserError("Turn QR ordering on in Settings first.");
    if (enabled && !(await loadPaymentKeys())) throw new UserError("Save the Razorpay keys first.");
    if (!enabled && !current.counterPayments && current.guestsCanOrder) {
      throw new UserError("Pay at the counter is off, so guests would have no way to pay. Turn it on in Settings first, or stop guests ordering.");
    }
    if (current.onlinePayments === enabled) return { ok: true };
    await atomic([...qrSettingWrite(current, { onlinePayments: enabled }, session, "QR_PAYMENTS_SET", { oldValue: { onlinePayments: current.onlinePayments }, newValue: { onlinePayments: enabled } })]);
    return done(enabled ? "Online payment is on: guests can pay with UPI or card." : "Online payment is off.");
  });
}

/** Compares Razorpay's settlement report (CSV) with the day's online payments. Nothing is saved. */
export async function checkSettlement(input: { csv: string; businessDate: string }): Promise<ActionResult<SettlementResult>> {
  return runAction(async () => {
    await assertSuper();
    const v = parsed(z.object({ csv: z.string().max(2_000_000, "That file is too large"), businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), input);
    const rows = parseSettlementCsv(v.csv);
    if (rows === null) throw new UserError("This doesn't look like a Razorpay settlement report. Download it from Razorpay → Reports → Settlements as CSV.");
    const payments = await getOnlinePayments(v.businessDate);
    return { ok: true, data: compareSettlement(rows, payments) };
  });
}
