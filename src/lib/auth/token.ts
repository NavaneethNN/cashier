import { jwtVerify, SignJWT } from "jose";

/**
 * The session cookie holds a short signed token that references a server-side
 * session row. The proxy verifies the signature only; the data-access layer reads
 * the session row, the account and its role on every request, so logout, password
 * changes and changes to a role apply immediately.
 */
export const SESSION_COOKIE = "kgc_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60; // one long shift

export type TokenPayload = {
  sid: string;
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
    const { sid } = payload as Partial<TokenPayload>;
    return typeof sid === "string" ? { sid } : null;
  } catch {
    return null;
  }
}
