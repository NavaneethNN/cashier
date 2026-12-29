"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@kg/db";
import { qrPaymentSettings } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditStatement } from "@kg/core/audit";
import { assertSuper } from "@/lib/auth/dal";
import { getQrSetting, qrSettingWrite } from "@kg/qr/qr-setting";
import { QrInputError } from "@kg/qr/errors";
import { getOnlinePayments } from "@kg/qr/online-payments";
import { getPaymentSetup, loadPaymentKeys } from "@kg/qr/payment-keys";
import { checkRazorpayKeys, KEY_ID, keyMode } from "@kg/qr/razorpay";
import { compareSettlement, parseSettlementCsv, type SettlementResult } from "@kg/qr/settlement";
import { seal } from "@kg/qr/secret-box";
import { isIsoDate } from "@kg/core/dates";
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
});

/** Saves the Razorpay keys after Razorpay accepts them. The secret is stored encrypted and never shown again. A webhook already set stays. */
export async function saveRazorpayKeys(input: z.input<typeof keysSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const v = parsed(keysSchema, input);
    // Going back to test keys by mistake would let anyone order without paying. Removing the live keys first also closes ordering.
    if (keyMode(v.keyId) === "test" && (await getPaymentSetup())?.mode === "live")
      throw new UserError("Live keys are in use. With test keys anyone could order without paying: remove the live keys first if you really want to test.", {
        keyId: "These are test keys",
      });
    try {
      await checkRazorpayKeys({ keyId: v.keyId, keySecret: v.keySecret });
    } catch (e) {
      if (e instanceof QrInputError) throw new UserError(e.message, { keySecret: "Not accepted by Razorpay" });
      throw new UserError("Couldn't reach Razorpay to check the keys. Try again in a minute.");
    }
    const values = { keyId: v.keyId, keySecretEnc: seal(v.keySecret), updatedBy: session.userId, updatedAt: new Date() };
    await atomic([
      db
        .insert(qrPaymentSettings)
        .values({ id: 1, ...values })
        .onConflictDoUpdate({ target: qrPaymentSettings.id, set: values }),
      auditStatement({
        userId: session.userId,
        action: "QR_PAYMENT_KEYS_SAVED",
        entityType: "settings",
        entityId: "qr_payment_settings",
        newValue: { keyId: v.keyId, mode: keyMode(v.keyId) },
      }),
    ]);
    return done(
      keyMode(v.keyId) === "live"
        ? "Razorpay live keys saved."
        : "Razorpay test keys saved. No real money is taken: anyone can order without paying until live keys are saved.",
    );
  });
}

/** Sets the secret of the optional webhook, or (null) stops using it. */
export async function setRazorpayWebhook(input: { secret: string | null }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const { secret } = parsed(z.object({ secret: z.string().trim().min(8, "At least 8 characters").max(100, "Too long").nullable() }), input);
    if (!(await loadPaymentKeys())) throw new UserError("Save the Razorpay keys first.");
    await atomic([
      db
        .update(qrPaymentSettings)
        .set({ webhookSecretEnc: secret === null ? null : seal(secret) })
        .where(eq(qrPaymentSettings.id, 1)),
      auditStatement({
        userId: session.userId,
        action: "QR_PAYMENTS_SET",
        entityType: "settings",
        entityId: "qr_payment_settings",
        newValue: { webhook: secret !== null },
      }),
    ]);
    return done(secret === null ? "The webhook is off. Remove it in Razorpay too." : "Webhook secret saved.");
  });
}

/** Removes the keys and turns online payment off: guests can't order any more. */
export async function removeRazorpayKeys(): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const current = await getQrSetting();
    await atomic([
      db.delete(qrPaymentSettings).where(eq(qrPaymentSettings.id, 1)),
      auditStatement({ userId: session.userId, action: "QR_PAYMENT_KEYS_REMOVED", entityType: "settings", entityId: "qr_payment_settings" }),
      ...qrSettingWrite(current, { onlinePayments: false, guestsCanOrder: false }, session, "QR_PAYMENTS_SET", {
        oldValue: { onlinePayments: current.onlinePayments },
        newValue: { onlinePayments: false },
      }),
    ]);
    return done("Razorpay keys removed. Guests can't order any more.");
  });
}

/** Turns online payment on (needs working keys) or off. It is the only way to pay, so off also stops guests ordering. */
export async function setOnlinePayments(input: { enabled: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const { enabled } = parsed(z.object({ enabled: z.boolean() }), input);
    const current = await getQrSetting();
    if (!current.enabled) throw new UserError("Turn QR ordering on in Settings first.");
    if (enabled && !(await loadPaymentKeys())) throw new UserError("Save the Razorpay keys first.");
    if (current.onlinePayments === enabled) return { ok: true };
    await atomic([
      ...qrSettingWrite(current, { onlinePayments: enabled, ...(!enabled && { guestsCanOrder: false }) }, session, "QR_PAYMENTS_SET", {
        oldValue: { onlinePayments: current.onlinePayments },
        newValue: { onlinePayments: enabled },
      }),
    ]);
    return done(enabled ? "Online payment is on. Let guests order in Settings → QR ordering." : "Online payment is off, so guests can't order.");
  });
}

/** Compares Razorpay's settlement report (CSV) with the day's online payments. Nothing is saved. */
export async function checkSettlement(input: { csv: string; businessDate: string }): Promise<ActionResult<SettlementResult>> {
  return runAction(async () => {
    await assertSuper();
    const v = parsed(z.object({ csv: z.string().max(2_000_000, "That file is too large"), businessDate: z.string().refine(isIsoDate, "Pick a day") }), input);
    const rows = parseSettlementCsv(v.csv);
    if (rows === null) throw new UserError("This doesn't look like a Razorpay settlement report. Download it from Razorpay → Reports → Settlements as CSV.");
    const payments = await getOnlinePayments(v.businessDate);
    return { ok: true, data: compareSettlement(rows, payments) };
  });
}
