/** Shared, client-safe constants. */

export const DEFAULT_UNITS = ["Pieces", "Bottles", "Packets", "Plates", "Cups", "Boxes", "Kilograms", "Litres"] as const;

/** Canonical display order of the cinema's sections. */
export const SECTION_SLUG_ORDER = ["gold", "lobby", "kitchen", "lounge"] as const;

export const STAFF_NAME_MAX = 80;
export const PRODUCT_NAME_MAX = 120;
export const UNIT_MAX = 30;
export const SECTION_NAME_MAX = 50;
export const REASON_MAX = 300;

/** Day-level status derived from a stock entry (or its absence). */
export type DayStatus = "PENDING" | "OPENING_COMPLETED" | "COMPLETED";

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  PENDING: "Pending",
  OPENING_COMPLETED: "Opening Completed",
  COMPLETED: "Fully Completed",
};
