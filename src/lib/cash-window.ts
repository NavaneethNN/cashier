import { businessDayEnd, closesAt, shiftTimes, WEEK_OFF, type WorkShift } from "./shifts";

/**
 * The declaration window of one person on one business day. It opens when
 * their shift starts and closes as their shift says (Admin → Shifts); without
 * a shift it is open all business day. The admin can reopen it for a while.
 */
export type CashWindow = {
  businessDate: string;
  shift: WorkShift | null;
  /** NOT_IN_VISTA: the day's Vista report is in and this person took no cash or card in it (set by getCashDay). */
  state: "OPEN" | "NOT_YET" | "CLOSED" | "WEEK_OFF" | "NOT_IN_VISTA";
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

