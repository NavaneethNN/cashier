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
