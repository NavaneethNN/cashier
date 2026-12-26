import { redirect } from "next/navigation";
import { requireSession, type Session, sessionHome } from "@/lib/auth/dal";
import { getCashHome } from "@/lib/data/cash";

/**
 * For the My Cash pages: people who declare their own cash and are not on the Duty Roster (those
 * declare on their staff pages). Someone whose role stopped declaring still gets in while a request waits for them.
 */
export async function requireOwnCash(): Promise<Session> {
  const session = await requireSession();
  if (session.access.onRoster) redirect("/staff/cash");
  if (session.access.declaresCash) return session;
  const { waiting, lockedNotice } = await getCashHome(session.userId);
  if (waiting === null && lockedNotice === null) redirect(sessionHome(session));
  return session;
}
