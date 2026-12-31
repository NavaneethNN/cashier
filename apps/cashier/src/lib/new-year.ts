/**
 * The New Year greeting shown after sign-in (components/new-year).
 *
 * It shows on the first page a signed-in person opens each day, from 1 to 7 January (IST calendar days),
 * until they close it; closing it keeps it away on that device until the next day. Outside the window
 * nothing renders and nothing is stored, so the code can stay in the app for next year.
 */

export const NEW_YEAR = { year: 2027, from: "2027-01-01", until: "2027-01-07" } as const;

const istDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });

/** Today's calendar date in India (YYYY-MM-DD). Unlike the business date, the New Year starts at midnight. */
export function istToday(now: Date = new Date()): string {
  return istDay.format(now);
}

/** Is the greeting season on for this day? */
export function newYearOn(day: string = istToday()): boolean {
  return day >= NEW_YEAR.from && day <= NEW_YEAR.until;
}

/** The browser key that remembers, per person, the last day they closed the greeting. */
export function newYearKey(userId: string): string {
  return `kg-new-year-${NEW_YEAR.year}:${userId}`;
}

/** "SANDHIYA SANDHIYA" → "Sandhiya", "raj kishore" → "Raj". Empty when there is no usable name. */
export function firstName(fullName: string | null | undefined): string {
  const word = (fullName ?? "").trim().split(/\s+/)[0] ?? "";
  if (!/\p{L}/u.test(word)) return "";
  return word.charAt(0).toLocaleUpperCase("en-IN") + word.slice(1).toLocaleLowerCase("en-IN");
}

/** Pages with their own bar or grid at the bottom, where the floating "open again" button would cover a button or a cell. */
const BUTTON_HIDDEN_ON = ["/admin/closing", "/admin/opening", "/admin/my-cash", "/admin/roster", "/allocation"];

/** Does the floating New Year button show on this page? The staff home and the office pages, not the forms. */
export function newYearButtonOn(path: string): boolean {
  if (path === "/staff") return true;
  if (path !== "/admin" && !path.startsWith("/admin/")) return false;
  return !BUTTON_HIDDEN_ON.some((p) => path === p || path.startsWith(`${p}/`));
}
