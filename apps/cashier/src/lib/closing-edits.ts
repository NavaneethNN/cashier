/**
 * Changes made to a closing count after it was submitted: staff edits (STOCK_EDITED) and
 * admin corrections (STOCK_CORRECTED), read from the audit log. The dashboard and the
 * Stock Closing pages show the latest one beside the submitted time (30 Dec 2026: a
 * closing edited later still showed only when it was first submitted).
 */

import { formatDateTime, formatTime } from "@kg/core/dates";

/** Audit actions that change a submitted count. */
export const COUNT_EDIT_ACTIONS = ["STOCK_EDITED", "STOCK_CORRECTED"] as const;

export type CountEdit = { at: Date; by: string | null };

/**
 * The submitted time comes from the server's clock and the log's time from the database's,
 * and an admin correction that completes a count logs itself in the same moment. Anything
 * this close to the submission is the submission itself.
 */
const SAME_MOMENT_MS = 5_000;

/**
 * The latest edit made after the closing was submitted, or null. Edits from before the
 * closing was submitted (opening changes) don't count: the submission is newer.
 */
export function lastEditAfterSubmit(closingSubmittedAt: Date | null | undefined, edits: readonly CountEdit[]): CountEdit | null {
  if (!closingSubmittedAt) return null;
  let last: CountEdit | null = null;
  for (const edit of edits) {
    if (edit.at.getTime() <= closingSubmittedAt.getTime() + SAME_MOMENT_MS) continue;
    if (!last || edit.at.getTime() > last.at.getTime()) last = edit;
  }
  return last;
}

/** A time beside another one: just the clock when both are on the same day (Asia/Kolkata), else with the date. */
export function timeBeside(at: Date | null | undefined, other: Date | null | undefined): string {
  const day = (d: Date) => formatDateTime(d).split(",")[0];
  return at && other && day(at) === day(other) ? formatTime(at) : formatDateTime(at);
}
