import { redirect } from "next/navigation";
import { type CashSession, requireAdmin } from "@/lib/auth/dal";

/** For the My Cash pages: a duty officer's session (they declare their own cash). The admin doesn't declare, so goes to the dashboard. */
export async function requireOfficerCash(): Promise<CashSession> {
  const session = await requireAdmin();
  if (session.role !== "DUTY_OFFICER") redirect("/admin");
  return { ...session, role: session.role };
}
