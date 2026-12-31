import { confirmQrOnlinePayment, findQrPayment, type Paid, startQrOnlineCheckout } from "@/actions/order";
import { refundText } from "@/lib/cart-lines";
import { deviceId, guestKey, newKey, payingKey } from "@/lib/guest-storage";
import { keepOrder } from "@/lib/order-history";
import { payWithRazorpay } from "@/lib/razorpay-checkout";
import { reach } from "@/lib/reach";
import type { CartLine } from "@kg/qr/cart";
import { cleanPhone } from "@kg/qr/phone";
import type { Delivery } from "@kg/qr/seats";

/** The order as the guest's bill shows it: the server prices it again and refuses it if anything changed. */
export type GuestOrderInput = {
  token: string;
  showId: string | null;
  delivery: Delivery;
  seat: string;
  guestName: string;
  guestPhone: string;
  notes: string;
  lines: CartLine[];
  /** What the bill says to pay: the subtotal less any spend target's money off. */
  totalPaise: number;
  /** The spend target the bill showed (@kg/qr/spend-target), if its money is off. */
  spendTargetId?: string | null;
};

/** One key per checkout: a second tap or a retry returns the same order. A changed order is a new checkout. */
export type CheckoutKey = { current: { of: string; key: string; at: number } };

export type PayOnline = {
  order: GuestOrderInput;
  /** The staff's pass for a test order. */
  test: string | null;
  checkout: CheckoutKey;
  /** As typed, for the next visit and for Razorpay's form. */
  name: string;
  phone: string;
  /** What Razorpay shows under the payee. */
  description: string;
  /** What the guest is waiting for, shown on the Pay button; null when nothing is. */
  setStep: (step: string | null) => void;
  setError: (error: string | null) => void;
  onPlaced: () => void;
  router: { push: (path: string) => void; refresh: () => void };
};

/**
 * Pay and place a guest's order: open a checkout on the server, pay in Razorpay's window, then confirm the payment.
 * Money may leave the guest's account without this page hearing of it, so every way out looks for the payment first.
 */
export async function payOnline({ order, test, checkout, name, phone, description, setStep, setError, onPlaced, router }: PayOnline): Promise<void> {
  const { token } = order;
  setError(null);
  setStep("Opening payment…");
  localStorage.setItem(guestKey, JSON.stringify({ name: name.trim(), phone: phone.trim() }));
  const of = JSON.stringify(order);
  // Also a new one after 10 minutes: the server takes no payment for a checkout opened long ago.
  if (checkout.current.of !== of || Date.now() - checkout.current.at > 10 * 60_000) checkout.current = { of, key: newKey(), at: Date.now() };
  const idempotencyKey = checkout.current.key;
  const [last] = (localStorage.getItem(payingKey(token)) ?? "").split("|");
  const input = { ...order, idempotencyKey, previousKey: last && last !== idempotencyKey ? last : null, device: deviceId(), test };
  const forget = () => (checkout.current = { of: "", key: "", at: 0 });
  const fail = (message: string) => {
    setStep(null);
    setError(message);
  };
  const offline = "Couldn't reach us. Check your connection and try again.";
  /** The payment went through: to the order, or how to get the money back. */
  const settled = (done: Paid) => {
    localStorage.removeItem(payingKey(token));
    if (done.kind === "refund") {
      forget();
      return fail(refundText(done.amountPaise));
    }
    keepOrder({ ...done, token, test });
    setStep("Order placed!");
    onPlaced();
    router.push(done.path);
  };
  const start = await startQrOnlineCheckout(input).catch(() => null);
  if (!start) return fail(offline);
  if (!start.ok || !start.data) {
    // Refused: a price or the menu may have changed, so it is loaded again. Nothing was paid with this checkout.
    forget();
    router.refresh();
    return fail(start.ok ? offline : start.error);
  }
  if (start.data.kind !== "pay") return settled(start.data);
  // Kept until the order is there, so it is found even if this page closes while paying.
  localStorage.setItem(payingKey(token), `${idempotencyKey}|${Date.now()}`);
  /** Money may have left the guest's account without this page hearing of it. */
  const late = async (message: string) => {
    setStep("Checking your payment…");
    const found = await reach(() => findQrPayment({ idempotencyKey }));
    return found?.ok && found.data ? settled(found.data) : fail(message);
  };
  let paid: Awaited<ReturnType<typeof payWithRazorpay>>;
  try {
    paid = await payWithRazorpay({
      keyId: start.data.keyId,
      razorpayOrderId: start.data.razorpayOrderId,
      amountPaise: start.data.amountPaise,
      payee: "KG Cinemas",
      description,
      name: name.trim(),
      phone: cleanPhone(phone) || undefined,
    });
  } catch (err) {
    return fail(err instanceof Error ? err.message : offline);
  }
  if (!paid) return late("Payment cancelled. Your order isn't placed yet.");
  setStep("Placing your order…");
  const signed = paid;
  const done = await reach(() => confirmQrOnlinePayment(signed));
  if (done?.ok && done.data) return settled(done.data);
  await late(done && !done.ok ? done.error : "We couldn't confirm the payment yet. If money left your account, show this screen at the counter.");
}
