import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { SESSION_COOKIE } from "@/lib/auth/token";

/**
 * Landing point when a cookie is present but its session is no longer valid
 * (expired, logged out elsewhere, password changed, account disabled).
 * Clears the stale cookie so the proxy stops treating the browser as signed in.
 * A session that is still valid is left alone (a link from another site must not sign
 * anyone out): signing out goes through the Sign out button.
 */
export async function GET(request: NextRequest) {
  if (await getSession()) return NextResponse.redirect(new URL("/", request.url));
  const response = NextResponse.redirect(new URL("/login?expired=1", request.url));
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
