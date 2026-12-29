import "server-only";
import { after } from "next/server";
import { audit } from "@kg/core/audit";
import { underLimit } from "./rate-limit";

/** At most this many entries an hour, so nobody can fill the audit log. */
const PER_HOUR = 20;
let last = 0;

/**
 * Someone sent news of a payment that Razorpay doesn't back: a wrong signature, or a payment that
 * isn't there, isn't for this checkout or isn't collected. Nothing was made of it. It is written in
 * the audit log (at most once a minute from each server), so the office can see that someone tries.
 */
export function reportRefused(why: string, about: { razorpayOrderId?: string | null; paymentId?: string | null } = {}): void {
  console.warn("[qr] payment refused:", why);
  if (Date.now() - last < 60_000) return;
  last = Date.now();
  after(async () => {
    try {
      if (!(await underLimit("refused-payments", PER_HOUR, 60))) return;
      await audit({ userId: null, action: "QR_PAYMENT_REFUSED", entityType: "qr_order", newValue: { why, ...about } });
    } catch (error) {
      console.error("[qr] refused payment not logged", error instanceof Error ? error.name : "");
    }
  });
}
