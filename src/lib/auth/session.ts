import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, lt, ne } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { sessions } from "@/db/schema";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signToken, verifyToken, type TokenPayload } from "./token";

/**
 * Starts a brand-new session (a fresh id on every login prevents session
 * fixation) and sets the HTTP-only cookie. Any previous session carried by
 * this browser is destroyed first.
 */
export async function startSession(userId: string, payload: Omit<TokenPayload, "sid">): Promise<void> {
  const jar = await cookies();
  const previous = await verifyToken(jar.get(SESSION_COOKIE)?.value);

  const sid = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await Promise.all([
    db.insert(sessions).values({ id: sid, userId, expiresAt }),
    // Housekeeping: drop the old session and this account's expired ones.
    previous ? db.delete(sessions).where(eq(sessions.id, previous.sid)) : null,
    db.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date()))),
  ]);

  jar.set(SESSION_COOKIE, await signToken({ sid, ...payload }, expiresAt), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/** Deletes the current session row and clears the cookie. */
export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = await verifyToken(jar.get(SESSION_COOKIE)?.value);
  if (token) await db.delete(sessions).where(eq(sessions.id, token.sid));
  jar.delete(SESSION_COOKIE);
}

/** Revokes every session of an account (password change, deactivation). */
export async function revokeUserSessions(userId: string, exceptSessionId?: string): Promise<void> {
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), exceptSessionId ? ne(sessions.id, exceptSessionId) : undefined));
}
