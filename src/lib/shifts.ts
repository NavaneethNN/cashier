/** Work shifts (client-safe). The admin, as duty officer, sets each person's shift per day. */
export const SHIFTS = [
  { id: "MORNING", label: "Morning", short: "M", hours: "9 AM – 6 PM" },
  { id: "MID", label: "Mid", short: "Mid", hours: "12 PM – 9 PM" },
  { id: "EVENING", label: "Evening", short: "E", hours: "5 PM – 3 AM" },
] as const;

export type Shift = (typeof SHIFTS)[number]["id"];
export const SHIFT_IDS: Shift[] = SHIFTS.map((s) => s.id);
export const isShift = (v: unknown): v is Shift => typeof v === "string" && (SHIFT_IDS as string[]).includes(v);
export const shiftInfo = (id: Shift) => SHIFTS.find((s) => s.id === id)!;
