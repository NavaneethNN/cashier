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

function load(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.addEventListener("load", () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Razorpay didn't load."))));
    script.addEventListener("error", () => {
      loading = null;
      reject(new Error("Couldn't reach the payment page. Check your connection and try again."));
    });
    document.head.append(script);
  });
  return loading;
}

/** Opens Checkout. Resolves with the signed result, or null if the guest closes it. */
export async function payWithRazorpay(p: {
  keyId: string;
  razorpayOrderId: string;
  amountPaise: number;
  payee: string;
  name?: string;
}): Promise<{ razorpayOrderId: string; razorpayPaymentId: string; signature: string } | null> {
  const Razorpay = await load();
  return new Promise((resolve) => {
    new Razorpay({
      key: p.keyId,
      order_id: p.razorpayOrderId,
      amount: p.amountPaise,
      currency: "INR",
      name: p.payee,
      description: "Food order",
      prefill: p.name ? { name: p.name } : undefined,
      
      handler: (r: CheckoutResponse) =>
        resolve({ razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}
