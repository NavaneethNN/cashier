import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { sections, sessions, users } from "@/db/schema";
import { SESSION_COOKIE, homePath, verifyToken } from "./token";

export type AdminSession = {
  sessionId: string;
  userId: string;
  username: string;
  role: "ADMIN";
  section: null;
};

export type StaffSession = {
  sessionId: string;
  userId: string;
  username: string;
  role: "STAFF";
  section: { id: string; slug: string; name: string; countOrder: string[] };
};

export type Session = AdminSession | StaffSession;

/**
 * Resolves the signed-in account from the session cookie. Verifies the token
 * signature, then confirms the session row is unexpired and the account (and
 * its section) is still active — a single indexed query, memoised per request.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const token = await verifyToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!token) return null;

  const [row] = await db
    .select({
      userId: users.id,
      username: users.username,
      role: users.role,
      userActive: users.isActive,
      sectionId: sections.id,
      sectionSlug: sections.slug,
      sectionName: sections.name,
      sectionActive: sections.isActive,
      sectionCountOrder: sections.countOrder,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(sections, eq(sections.id, users.sectionId))
    .where(and(eq(sessions.id, token.sid), gt(sessions.expiresAt, new Date())))
    .limit(1);

  if (!row || !row.userActive) return null;

  if (row.role === "ADMIN") {
    return { sessionId: token.sid, userId: row.userId, username: row.username, role: "ADMIN", section: null };
  }
  if (!row.sectionId || !row.sectionSlug || !row.sectionName || !row.sectionActive) return null;
  return {
    sessionId: token.sid,
    userId: row.userId,
    username: row.username,
    role: "STAFF",
    section: { id: row.sectionId, slug: row.sectionSlug, name: row.sectionName, countOrder: row.sectionCountOrder ?? [] },
  };
});

/** Clears a stale/revoked cookie and returns to the login page. */
const SIGNED_OUT = "/api/auth/signed-out";

export function sessionHome(session: Session): string {
  return homePath({ role: session.role, section: session.section?.slug ?? null });
}

/** For pages: the admin session, or a redirect. */
export async function requireAdmin(): Promise<AdminSession> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (session.role !== "ADMIN") redirect(sessionHome(session));
  return session;
}

/** For pages: the staff session for `slug`, or a redirect to the account's own home. */
export async function requireStaff(slug: string): Promise<StaffSession> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (session.role !== "STAFF" || session.section.slug !== slug) redirect(sessionHome(session));
  return session;
}

export class AuthorizationError extends Error {
  constructor(message = "You are not allowed to do that. Please sign in again.") {
    super(message);
    this.name = "AuthorizationError";
  }
}

/** For server actions and route handlers: throws instead of redirecting. */
export async function assertAdmin(): Promise<AdminSession> {
  const session = await getSession();
  if (session?.role !== "ADMIN") throw new AuthorizationError();
  return session;
}

export async function assertStaff(): Promise<StaffSession> {
  const session = await getSession();
  if (session?.role !== "STAFF") throw new AuthorizationError();
  return session;
}
