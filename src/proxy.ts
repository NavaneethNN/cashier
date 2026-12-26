import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifyToken } from "@/lib/auth/token";

/** The store person's old pages, now the same office pages everyone uses. */
const MOVED: Record<string, string> = { "/store": "/admin/opening", "/store/closing": "/admin/closing", "/store/categories": "/admin/categories" };

/**
 * Optimistic routing only: verifies the cookie signature (no database call). What an account
 * may open depends on its role, read from the database: "/" sends each person to their own home,
 * and every page, server action and route handler checks access in the data-access layer.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = await verifyToken(request.cookies.get(SESSION_COOKIE)?.value);
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url));

  if (!token) {
    if (pathname === "/login") return NextResponse.next();
    const response = to("/login");
    if (request.cookies.has(SESSION_COOKIE)) response.cookies.delete(SESSION_COOKIE);
    return response;
  }
  if (pathname === "/login") return to("/");
  if (MOVED[pathname]) return to(`${MOVED[pathname]}${search}`);
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/no-access", "/admin/:path*", "/staff/:path*", "/store/:path*", "/allocation/:path*"],
};
