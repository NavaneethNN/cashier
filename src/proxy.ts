import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, canAllocate, homePath, verifyToken } from "@/lib/auth/token";
import { isAdminRole, isStaffRole, isStoreRole } from "@/lib/roles";

/**
 * Optimistic routing only: verifies the cookie signature (no database call)
 * to send each account to its own area. Authoritative checks happen in the
 * data-access layer on every page, server action and route handler.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = await verifyToken(request.cookies.get(SESSION_COOKIE)?.value);
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url));

  if (!token) {
    if (pathname === "/login") return NextResponse.next();
    const response = to("/login");
    if (request.cookies.has(SESSION_COOKIE)) response.cookies.delete(SESSION_COOKIE);
    return response;
  }

  const home = homePath(token);
  if (pathname === "/" || pathname === "/login") return to(home);
  if (pathname.startsWith("/admin") && !isAdminRole(token.role)) return to(home);
  if (pathname.startsWith("/staff") && !isStaffRole(token.role)) return to(home);
  if (pathname.startsWith("/store") && !isStoreRole(token.role)) return to(home);
  if (pathname.startsWith("/allocation") && !canAllocate(token.role)) return to(home);
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/admin/:path*", "/staff/:path*", "/store/:path*", "/allocation/:path*"],
};
