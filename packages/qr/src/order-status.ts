/**
 * The QR order lifecycle, as in the Srimurugan app (src/lib/orderStatusUpdate.ts):
 * New (placed) -> Preparing -> Delivered (served), or Cancelled while it is open.
 *
 * `ready` is a stop on the way only where the next step is someone else's: a section that finished
 * its part for the section that delivers the order, or an order the guest collects at the counter.
 * `accepted` is no longer set; older orders in it count as Preparing.
 *
 * Who may do it is the Orders permission of the person's role: Edit takes an order through every
 * step, and cancelling needs its own switch.
 */
export const ORDER_STATUSES = ["placed", "accepted", "preparing", "ready", "served", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const OPEN_STATUSES: readonly OrderStatus[] = ["placed", "accepted", "preparing", "ready"];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  placed: "New",
  accepted: "Preparing",
  preparing: "Preparing",
  ready: "Ready",
  served: "Delivered",
  cancelled: "Cancelled",
};

/** What someone may do with QR orders, from their role (apps/cashier/src/lib/auth/qr.ts). */
export type QrCapabilities = {
  /** Every step from accepting to delivering. */
  changes: boolean;
  /** Cancelling an open order. */
  cancels: boolean;
};

const NEXT: Record<OrderStatus, readonly OrderStatus[]> = {
  placed: ["preparing"],
  accepted: ["ready", "served"],
  preparing: ["ready", "served"],
  ready: ["served"],
  served: [],
  cancelled: [],
};

/** Null when allowed, otherwise the reason it isn't. */
export function checkTransition(from: OrderStatus, to: OrderStatus, c: QrCapabilities): string | null {
  if (from === to || !OPEN_STATUSES.includes(from)) return `This order is already ${STATUS_LABEL[from].toLowerCase()}.`;
  if (to !== "cancelled" && !NEXT[from].includes(to)) {
    return `An order can't go from ${STATUS_LABEL[from].toLowerCase()} to ${STATUS_LABEL[to].toLowerCase()}.`;
  }
  if (to === "cancelled") return c.cancels ? null : "Your role can't cancel orders.";
  if (!c.changes) return "Your role can only view orders.";
  return null;
}

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

/**
 * How an order was paid. Always online (Razorpay): an order is made only once it is paid. The
 * others are on orders from when guests could also pay at the counter.
 */
export type PaidVia = "online" | "cash" | "card" | "upi";
export const PAID_VIA_LABEL: Record<PaidVia, string> = { online: "Online", cash: "Cash", card: "Card", upi: "UPI" };
