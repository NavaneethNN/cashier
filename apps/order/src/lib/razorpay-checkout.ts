"use client";

// Copied from Qros (packages/venue/lib/razorpay-checkout.ts).

// Razorpay Checkout runs from Razorpay's own script (it must be loaded from their domain).
// Loaded on first use only, so menus that never take payments don't fetch it.

interface CheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
type RazorpayCtor = new (options: Record<string, unknown>) => { open(): void };

let loading: Promise<RazorpayCtor> | null = null;

/** Loads Checkout while the guest is still filling in the form, so it opens at once when they tap Pay. */
export function preloadRazorpay(): void {
  load().catch(() => undefined);
}

function load(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.addEventListener("load", () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Razorpay didn't load."))));
    script.addEventListener("error", () => {
      loading = null;
      script.remove();
      reject(new Error("Couldn't reach the payment page. Check your connection and try again."));
    });
    document.head.append(script);
  });
  return loading;
}

/** Seconds the payment window stays open: as long as the guest's items are held (HOLD_MINUTES in packages/qr/src/orders.ts). */
const OPEN_SECONDS = 15 * 60;

/** Opens Checkout. Resolves with the signed result, or null if the guest closes it or it runs out of time. */
export async function payWithRazorpay(p: {
  keyId: string;
  razorpayOrderId: string;
  amountPaise: number;
  payee: string;
  /** What the guest is paying for: "Food order · Seat F12". */
  description: string;
  name?: string;
  phone?: string;
}): Promise<{ razorpayOrderId: string; razorpayPaymentId: string; signature: string } | null> {
  const Razorpay = await load();
  return new Promise((resolve) => {
    new Razorpay({
      key: p.keyId,
      order_id: p.razorpayOrderId,
      amount: p.amountPaise,
      currency: "INR",
      name: p.payee,
      description: p.description,
      // Razorpay asks for a mobile number: one the guest already gave isn't typed twice.
      prefill: { ...(p.name && { name: p.name }), ...(p.phone && { contact: `+91${p.phone}` }) },
      timeout: OPEN_SECONDS,
      handler: (r: CheckoutResponse) =>
        resolve({ razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      // Asks before closing: a guest coming back from their UPI app must not close a payment under way by mistake.
      modal: { ondismiss: () => resolve(null), confirm_close: true },
    }).open();
  });
}
