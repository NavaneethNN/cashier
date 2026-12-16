/**
 * Change cash (client-safe, pure). When a Morning or Mid shift person closes
 * their cash they may hand change cash to any staff member (any section;
 * people on an Evening shift that day are listed first):
 *
 *  PENDING   sent; the evening person accepts or rejects it
 *  ACCEPTED  they hold it, and return it when they close their own cash
 *  REJECTED  back to the giver: hand it to someone else, or put it back in
 *            their own cash (counted by note, so their total stays the same)
 *  RETURNED  the evening person closed their cash and gave back the same
 *            amount ("Cash closed"); waiting for the admin
 *  CONFIRMED the admin accepted it; the giver is told
 *
 * The admin can send a RETURNED handover back (ACCEPTED again, with a note).
 * The giver's cash total includes the change cash; the evening person's
 * returned change is kept apart from their own cash.
 */
import type { Shift } from "./shifts";

export const HANDOVER_STATUSES = ["PENDING", "ACCEPTED", "REJECTED", "RETURNED", "CONFIRMED"] as const;
export type HandoverStatus = (typeof HANDOVER_STATUSES)[number];

/** What each side sees for a status. */
export const HANDOVER_LABEL: Record<HandoverStatus, { giver: string; receiver: string; admin: string }> = {
  PENDING: { giver: "Waiting for them to accept", receiver: "Waiting for you to accept", admin: "Not accepted yet" },
  ACCEPTED: { giver: "Accepted: they hold it", receiver: "With you: return it when you close your cash", admin: "Accepted: they hold it" },
  REJECTED: { giver: "Rejected", receiver: "You rejected it", admin: "Rejected" },
  RETURNED: { giver: "Returned: waiting for the admin", receiver: "Cash closed: waiting for the admin", admin: "Cash closed: accept it" },
  CONFIRMED: { giver: "Handed over and closed", receiver: "Closed by the admin", admin: "Closed" },
};

/** Shifts that hand change cash over, and the shift that receives it. */
export const GIVES_CHANGE: readonly Shift[] = ["MORNING", "MID"];
export const RECEIVES_CHANGE: readonly Shift[] = ["EVENING"];
export const canGiveChange = (worksAs: Shift | null | undefined) => !!worksAs && GIVES_CHANGE.includes(worksAs);
export const canReceiveChange = (worksAs: Shift | null | undefined) => !!worksAs && RECEIVES_CHANGE.includes(worksAs);

/** Longest note the evening person or the admin can add. */
export const HANDOVER_NOTE_MAX = 300;

/** What the evening person agrees to when accepting. */
export function acceptanceText(amount: string, giver: string): string {
  return `I have received ${amount} change cash from ${giver}. I will return it when I close my cash at the end of my shift.`;
}
