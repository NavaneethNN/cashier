import { redirect } from "next/navigation";
import { requireSession, type Session, sessionHome } from "@/lib/auth/dal";
import { getCashHome, hasOwnCash } from "@/lib/data/cash";

/**
 * For the My Cash pages: people who declare their own cash and are not on the Duty Roster (those
 * declare on their staff pages). Someone whose role doesn't declare gets in only when Vista shows them billing or something waits for them.
 */
export async function requireOwnCash(): Promise<Session> {
  const session = await requireSession();
  if (session.access.onRoster) redirect("/staff/cash");
  if (!hasOwnCash(session, await getCashHome(session))) redirect(sessionHome(session));
  return session;
}
