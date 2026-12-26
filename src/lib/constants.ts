/** Shared, client-safe constants. */

export const DEFAULT_UNITS = ["Pieces", "Bottles", "Packets", "Plates", "Cups", "Boxes", "Kilograms", "Litres"] as const;

/** Canonical display order of the cinema's sections. */
export const SECTION_SLUG_ORDER = ["gold", "lobby", "kitchen", "lounge", "box-office"] as const;

export const STAFF_NAME_MAX = 80;
export const PRODUCT_NAME_MAX = 120;
export const CATEGORY_NAME_MAX = 60;
export const UNIT_MAX = 30;
export const SECTION_NAME_MAX = 50;
export const ROLE_NAME_MAX = 40;
export const REASON_MAX = 300;

/**
 * Day-level status derived from a stock entry (or its absence):
 * PENDING → OPENING_COMPLETED → COMPLETED (closing submitted, staff may still
 * edit) → CLOSED (admin closed the day; counts are locked for staff).
 */
export type DayStatus = "PENDING" | "OPENING_COMPLETED" | "COMPLETED" | "CLOSED";

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  PENDING: "Pending",
  OPENING_COMPLETED: "Opening Completed",
  COMPLETED: "Closing Completed",
  CLOSED: "Fully Completed",
};

export function dayStatus(
  entry: { status: Exclude<DayStatus, "CLOSED">; closedAt: Date | null } | null | undefined,
): DayStatus {
  if (!entry) return "PENDING";
  if (entry.closedAt) return "CLOSED";
  return entry.status;
}
