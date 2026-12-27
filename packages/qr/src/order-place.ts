/**
 * Where an order goes, for tickets, the kitchen display and the guest tracker:
 * "Screen 2 · Seat F12" plus when, or "Screen 2 · Collect at counter".
 * Copied from Qros (packages/venue/lib/order-place.ts), without tables.
 */
import { BUSINESS_TIMEZONE } from "@kg/core/dates";
import type { Delivery } from "./seats";

export interface PlacedFields {
  screenName: string | null;
  seat: string | null;
  delivery: Delivery;
  intervalAt: Date | null;
  /** The section the guest collects from, or that brings it. */
  serveSectionName?: string | null;
}

export function orderPlace(o: PlacedFields): { where: string; when: string | null } {
  const screen = o.screenName ?? "Cinema";
  if (o.delivery === "collect") return { where: `${screen} · Collect at ${o.serveSectionName ? `${o.serveSectionName} counter` : "counter"}`, when: null };
  const where = `${screen} · Seat ${o.seat ?? "-"}`;
  if (o.delivery === "seat") return { where, when: "Deliver now" };
  const at = o.intervalAt
    ? new Date(o.intervalAt).toLocaleTimeString("en-IN", { timeZone: BUSINESS_TIMEZONE, hour: "numeric", minute: "2-digit" })
    : "";
  return { where, when: `At the interval${at ? ` (${at})` : ""}` };
}
