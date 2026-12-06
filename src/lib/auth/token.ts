import { jwtVerify, SignJWT } from "jose";
import type { Role } from "@/db/schema";

/**
 * The session cookie holds a short signed token that references a server-side
 * session row. The proxy verifies the signature for cheap optimistic routing;
 * the data-access layer additionally checks the session row on every request,
 * so logout and password changes revoke access immediately.
 */
export const SESSION_COOKIE = "kgc_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60; // one long shift

export type TokenPayload = {
  sid: string;
  role: Role;
  /** Section slug for staff accounts, null for admin. */
  section: string | null;
};

let cachedKey: Uint8Array | null = null;
function key(): Uint8Array {
  if (cachedKey) return cachedKey;
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET must be set to at least 32 characters");
  }
  cachedKey = new TextEncoder().encode(secret);
  return cachedKey;
}

export async function signToken(payload: TokenPayload, expiresAt: Date): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(key());
}

export async function verifyToken(token: string | undefined): Promise<TokenPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    const { sid, role, section } = payload as Partial<TokenPayload>;
    if (typeof sid !== "string" || (role !== "ADMIN" && role !== "STAFF")) return null;
    if (role === "STAFF" && typeof section !== "string") return null;
    return { sid, role, section: role === "STAFF" ? (section as string) : null };
  } catch {
    return null;
  }
}

/** Where an account lands after signing in. */
export function homePath(payload: Pick<TokenPayload, "role" | "section">): string {
  return payload.role === "ADMIN" ? "/admin" : `/staff/${payload.section}`;
}
