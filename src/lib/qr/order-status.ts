/**
 * The QR order lifecycle, copied from Qros (packages/core/order-status.ts):
 * placed -> accepted -> preparing -> ready -> served, or cancelled from any open state.
 *
 * Qros checks a venue role (kitchen, runner, cashier, manager). Here the same rules are written
 * against what the person's role allows: the Prepares orders and Hands over orders switches, and
 * Edit on the Orders office page for the manager steps (cancel, and every step in a pinch).
 */
export const ORDER_STATUSES = ["placed", "accepted", "preparing", "ready", "served", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const OPEN_STATUSES: readonly OrderStatus[] = ["placed", "accepted", "preparing", "ready"];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  placed: "New",
  accepted: "Accepted",
  preparing: "Preparing",
  ready: "Ready",
  served: "Handed over",
  cancelled: "Cancelled",
};

/** What someone may do with QR orders, from their role (see `qrCapabilities` in permissions). */
export type QrCapabilities = {
  /** Kitchen work: accept, start preparing, mark ready. */
  prepares: boolean;
  /** Runner or counter: hand a ready order to the guest. */
  handsOver: boolean;
  /** Edit on Orders: every step, and cancelling. */
  manages: boolean;
};

const NEXT: Record<OrderStatus, readonly OrderStatus[]> = {
  placed: ["accepted", "preparing"],
  accepted: ["preparing", "ready"],
  preparing: ["ready"],
  ready: ["served"],
  served: [],
  cancelled: [],
};

function allowed(to: OrderStatus, c: QrCapabilities): boolean {
  if (c.manages) return to !== "placed";
  switch (to) {
    case "accepted":
      return c.prepares || c.handsOver;
    case "preparing":
    case "ready":
      return c.prepares;
    case "served":
      return c.handsOver;
    default:
      return false;
  }
}

/** Null when allowed, otherwise the reason it isn't. */
export function checkTransition(from: OrderStatus, to: OrderStatus, c: QrCapabilities): string | null {
  if (from === to || !OPEN_STATUSES.includes(from)) return `This order is already ${STATUS_LABEL[from].toLowerCase()}.`;
  if (to !== "cancelled" && !NEXT[from].includes(to)) {
    return `An order can't go from ${STATUS_LABEL[from].toLowerCase()} to ${STATUS_LABEL[to].toLowerCase()}.`;
  }
  if (!allowed(to, c)) {
    return to === "cancelled" ? "Only someone with Edit on Orders can cancel an order." : `Your role can't mark orders ${STATUS_LABEL[to].toLowerCase()}.`;
  }
  return null;
}

/** The usual next step, for one-tap buttons on the kitchen display and the orders board. */
export function nextStatus(from: OrderStatus): OrderStatus | null {
  return NEXT[from][0] ?? null;
}

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

export const PAYMENT_METHODS = ["cash", "card", "upi"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_LABEL: Record<PaymentMethod, string> = { cash: "Cash", card: "Card", upi: "UPI" };
/** How an order was paid: at the counter (cash, card, UPI) or online before it was placed (Razorpay). */
export type PaidVia = PaymentMethod | "online";
export const PAID_VIA_LABEL: Record<PaidVia, string> = { ...PAYMENT_LABEL, online: "Online" };

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === "string" && (PAYMENT_METHODS as readonly string[]).includes(value);
}

/**
 * Pay at the counter (the pilot): the guest pays at the counter.
 * Null when `takesPayments` may record a payment now, otherwise why not.
 */
export function checkPayment(o: { status: OrderStatus; paid: boolean }, takesPayments: boolean): string | null {
  if (!takesPayments) return "Your role doesn't take QR payments.";
  if (o.paid) return "This order is already paid.";
  if (o.status === "cancelled") return "This order is cancelled.";
  return null;
}

/**
 * Handing a ready order to the guest. An unpaid order is handed over only by someone who takes
 * payments, with the method the guest paid by, so no order leaves the counter unpaid.
 */
export function checkHandOver(
  o: { status: OrderStatus; paid: boolean },
  c: QrCapabilities & { takesPayments: boolean },
  method: PaymentMethod | null,
): string | null {
  const move = checkTransition(o.status, "served", c);
  if (move) return move;
  if (!o.paid) {
    if (!c.takesPayments && !c.manages) return "This order isn't paid yet. Ask someone who takes QR payments to hand it over.";
    if (!method) return "Pick how the guest paid.";
  }
  return null;
}
