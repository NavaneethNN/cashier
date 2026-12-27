/**
 * The few Razorpay calls QR ordering needs, with plain fetch (razorpay.com/docs/api). Copied from
 * Qros (packages/core/razorpay.ts). It only takes money: refunds are given in cash (./refunds.ts),
 * so there is no refund call here. RAZORPAY_API_URL points at a stub in local
 * testing; it defaults to the real API.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { QrInputError } from "./errors";

export interface RazorpayKeys {
  keyId: string;
  keySecret: string;
}

const api = () => process.env.RAZORPAY_API_URL ?? "https://api.razorpay.com";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Calls Razorpay, retrying network errors, 429 and 5xx up to 3 times with backoff. */
async function call<T>(keys: RazorpayKeys, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const auth = `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString("base64")}`;
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    try {
      const init: RequestInit = { method, headers: { authorization: auth, "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) };
      if (method === "POST") init.body = JSON.stringify(body ?? {});
      res = await fetch(`${api()}${path}`, init);
    } catch (error) {
      if (attempt >= 2) throw error;
    }
    if (res && res.status !== 429 && res.status < 500) {
      if (res.status === 401) throw new QrInputError("Razorpay rejected these keys. Check the key id and secret.");
      if (!res.ok) {
        const text = await res.text();
        let description = "";
        try {
          description = (JSON.parse(text) as { error?: { description?: string } }).error?.description ?? "";
        } catch {}
        throw new QrInputError(`Razorpay said: ${description || `error ${res.status}`}`);
      }
      return (await res.json()) as T;
    }
    if (attempt >= 2) throw new Error(`Razorpay ${method} ${path} failed: ${res?.status ?? "network"}`);
    await sleep(300 * 2 ** attempt);
  }
}

/** Throws when Razorpay doesn't accept the keys. */
export async function checkRazorpayKeys(keys: RazorpayKeys): Promise<void> {
  await call(keys, "GET", "/v1/orders?count=1");
}

export async function createRazorpayOrder(keys: RazorpayKeys, amountPaise: number, receipt: string): Promise<{ id: string }> {
  // Razorpay collects (captures) each payment itself, whatever the account's own setting is.
  const payment = { capture: "automatic", capture_options: { automatic_expiry_period: 15, refund_speed: "normal" } };
  return call(keys, "POST", "/v1/orders", { amount: amountPaise, currency: "INR", receipt, payment });
}

export interface RazorpayPayment {
  id: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  amount: number;
  order_id?: string | null;
  /** Seconds since 1970. */
  created_at?: number;
}

export const paidAt = (p: Pick<RazorpayPayment, "created_at">): Date | null => (p.created_at ? new Date(p.created_at * 1000) : null);

export async function fetchPayment(keys: RazorpayKeys, paymentId: string): Promise<RazorpayPayment> {
  return call(keys, "GET", `/v1/payments/${encodeURIComponent(paymentId)}`);
}

/** Collects a payment the guest's bank has only set aside (authorized). */
export async function capturePayment(keys: RazorpayKeys, paymentId: string, amountPaise: number): Promise<RazorpayPayment> {
  return call(keys, "POST", `/v1/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountPaise, currency: "INR" });
}

/** The payments tried for a Razorpay order (failed tries too). */
export async function orderPayments(keys: RazorpayKeys, orderId: string): Promise<RazorpayPayment[]> {
  return (await call<{ items?: RazorpayPayment[] }>(keys, "GET", `/v1/orders/${encodeURIComponent(orderId)}/payments`)).items ?? [];
}

function hmacMatches(secret: string, payload: string, signature: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The signature Checkout hands the browser after a successful payment. */
export function verifyPaymentSignature(keySecret: string, orderId: string, paymentId: string, signature: string): boolean {
  return hmacMatches(keySecret, `${orderId}|${paymentId}`, signature);
}

/** X-Razorpay-Signature on a webhook, over the raw request body. An empty secret matches nothing: anyone could sign with it. */
export function verifyWebhookSignature(webhookSecret: string, rawBody: string, signature: string): boolean {
  return webhookSecret !== "" && hmacMatches(webhookSecret, rawBody, signature);
}

export const KEY_ID = /^rzp_(test|live)_[A-Za-z0-9]{6,40}$/;
export const keyMode = (keyId: string): "test" | "live" => (keyId.startsWith("rzp_live_") ? "live" : "test");
