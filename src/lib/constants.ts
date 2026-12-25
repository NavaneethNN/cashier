/** Shared, client-safe constants. */

export const DEFAULT_UNITS = ["Pieces", "Bottles", "Packets", "Plates", "Cups", "Boxes", "Kilograms", "Litres"] as const;

/** Canonical display order of the cinema's sections. */
export const SECTION_SLUG_ORDER = ["gold", "lobby", "kitchen", "lounge", "box-office"] as const;

/**
 * Sections where staff only declare cash & card: no stock is counted there, so
 * they have no products, counts, receipts, closing sheets or stock exports. They
 * are on the Duty Roster like any other section (that is what puts people on
 * duty, and so able to declare cash).
 */
export const CASH_ONLY_SLUGS: readonly string[] = ["box-office"];

/** Does staff in this section count stock? (False for the Box Office: cash declaration only.) */
export const countsStock = (slug: string) => !CASH_ONLY_SLUGS.includes(slug);

export const STAFF_NAME_MAX = 80;
export const PRODUCT_NAME_MAX = 120;
export const CATEGORY_NAME_MAX = 60;
export const UNIT_MAX = 30;
export const SECTION_NAME_MAX = 50;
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
