import { CheckCircle2, ChefHat, Clock, HandPlatter, type LucideIcon } from "lucide-react";
import type { OrderStatus } from "@kg/qr/order-status";

export type Step = { key: OrderStatus; label: string; icon: LucideIcon };

/** Received → being prepared → delivered; an order to collect is also called when it is ready. */
const stepsFor = (collect: boolean): Step[] => [
  { key: "placed", label: "Order received", icon: Clock },
  { key: "preparing", label: "Being prepared", icon: ChefHat },
  ...(collect ? [{ key: "ready", label: "Ready: please collect it", icon: CheckCircle2 } as const] : []),
  { key: "served", label: collect ? "Collected" : "Delivered to your seat", icon: HandPlatter },
];

/** For a seat, a finished part waiting to be brought is still "being prepared". */
const stepKey = (status: OrderStatus, collect: boolean): OrderStatus => (status === "accepted" || (status === "ready" && !collect) ? "preparing" : status);

/** The steps of an order as its guest sees them, and which one it is at (-1: cancelled). */
export function orderSteps(status: OrderStatus, collect: boolean): { steps: Step[]; at: number } {
  const steps = stepsFor(collect);
  return { steps, at: steps.findIndex((s) => s.key === stepKey(status, collect)) };
}

/** Where one section's part of an order stands. */
export const partLabel = (status: OrderStatus, collect: boolean) =>
  ({
    placed: "Received",
    accepted: "Being prepared",
    preparing: "Being prepared",
    ready: "Ready to collect",
    served: collect ? "Collected" : "Delivered",
    cancelled: "Cancelled",
  })[stepKey(status, collect)];
