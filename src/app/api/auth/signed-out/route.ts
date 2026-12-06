import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/token";

/**
 * Landing point when a cookie is present but its session is no longer valid
 * (expired, logged out elsewhere, password changed, account disabled).
 * Clears the stale cookie so the proxy stops treating the browser as signed in.
 */
export function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/login?expired=1", request.url));
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
