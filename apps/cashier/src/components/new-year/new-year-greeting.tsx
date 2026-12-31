import { eq } from "drizzle-orm";
import { db } from "@kg/db";
import { roles } from "@kg/db/schema";
import { getSession } from "@/lib/auth/dal";
import { firstName, istToday, NEW_YEAR, newYearKey, newYearOn } from "@/lib/new-year";
import { NewYearPopup } from "./new-year-popup";

/**
 * The Happy New Year pop-up for everyone who signs in (staff, office and admin), 1 to 7 January.
 * Shown once a day per person until they close it (see lib/new-year.ts); a floating button opens it again.
 */
export async function NewYearGreeting() {
  // The session (a cookie) comes first: it makes this part of the page per request, so the date is read when the page is served.
  const session = await getSession();
  if (!session) return null;
  const today = istToday();
  if (!newYearOn(today)) return null;
  // Admins and duty officers are thanked for leading the team. Duty officers by the starting role's fixed key, so renaming the role keeps it.
  const [role] =
    session.access.isSuper || session.passwordLogin ? [] : await db.select({ key: roles.key }).from(roles).where(eq(roles.id, session.roleId)).limit(1);
  const leader = session.passwordLogin || session.access.isSuper || role?.key === "duty_officer";
  // The password account is "admin", not a person's name: greet it without one.
  const name = session.passwordLogin ? "" : firstName(session.fullName);
  return <NewYearPopup storageKey={newYearKey(session.userId)} today={today} name={name} leader={leader} year={NEW_YEAR.year} />;
}
