import { redirect } from "next/navigation";
import { getSession, sessionHome, SIGNED_OUT } from "@/lib/auth/dal";

/** Sends each person to the pages their role opens (or to the login page). */
export async function GET(): Promise<never> {
  const session = await getSession();
  redirect(session ? sessionHome(session) : SIGNED_OUT);
}
