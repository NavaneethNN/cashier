import { businessDayEnd, closesAt, shiftTimes, WEEK_OFF, type WorkShift } from "./shifts";

/**
 * The declaration window of one person on one business day. It opens when
 * their shift starts and closes as their shift says (Admin → Shifts); without
 * a shift it is open all business day. The admin can reopen it for a while.
 */
export type CashWindow = {
  businessDate: string;
  shift: WorkShift | null;
  /**
   * Set by getCashDay. NOT_IN_VISTA: the day's Vista report is in and this person took no cash or
   * card in it. NO_CASH_SECTION: they are in a section with no cash (the Kitchen) that day, and
   * Vista does not show them billing. NOT_IN_ROLE: the same for a role that doesn't declare cash.
   */
  state: "OPEN" | "NOT_YET" | "CLOSED" | "WEEK_OFF" | "NOT_IN_VISTA" | "NO_CASH_SECTION" | "NOT_IN_ROLE";
  opensAt: Date | null;
  /** When it closes (or closed), counting a reopening. */
  closesAt: Date;
  /** The admin reopened it until this time. */
  reopenedUntil: Date | null;
};

export function cashWindow(
  businessDate: string,
  entry: WorkShift | typeof WEEK_OFF | null,
  reopenedUntil: Date | null,
  now: Date = new Date(),
): CashWindow {
  const shift = entry && entry !== WEEK_OFF ? entry : null;
  const opensAt = shift ? shiftTimes(shift, businessDate).start : null;
  const normal = shift ? closesAt(shift, businessDate, "cash")! : businessDayEnd(businessDate);
  const reopened = reopenedUntil && reopenedUntil > now ? reopenedUntil : null;
  const close = reopened && reopened > normal ? reopened : normal;
  const state =
    entry === WEEK_OFF && !reopened ? "WEEK_OFF" : reopened ? "OPEN" : opensAt && now < opensAt ? "NOT_YET" : now >= close ? "CLOSED" : "OPEN";
  return { businessDate, shift, state, opensAt, closesAt: close, reopenedUntil: reopened };
}

/** Cash states in which there is nothing to declare. */
export const nothingToDeclare = (state: CashWindow["state"]) => state === "NOT_IN_VISTA" || state === "NO_CASH_SECTION" || state === "NOT_IN_ROLE";

/**
 * Someone in a section with no cash, for a day they have not declared. Vista shows them billing:
 * they are asked to declare, any time until the business day ends (their shift's own closing time
 * may have passed when the report comes in). Otherwise there is nothing to declare, unless the
 * admin reopened it for them.
 */
export function noCashSectionWindow(w: CashWindow, billedInVista: boolean, now: Date = new Date()): CashWindow {
  if (w.reopenedUntil || w.state === "WEEK_OFF") return w;
  if (!billedInVista) return { ...w, state: "NO_CASH_SECTION" };
  const end = businessDayEnd(w.businessDate);
  return w.state === "CLOSED" && now < end ? { ...w, state: "OPEN", closesAt: end } : w;
}

/**
 * The same for someone whose role doesn't declare cash: they are asked only for a day Vista shows
 * them billing (or the admin reopened it for them), as someone has to account for that money.
 */
export function notInRoleWindow(w: CashWindow, billedInVista: boolean, now: Date = new Date()): CashWindow {
  if (!billedInVista && !w.reopenedUntil) return { ...w, state: "NOT_IN_ROLE" };
  return noCashSectionWindow(w, billedInVista, now);
}
