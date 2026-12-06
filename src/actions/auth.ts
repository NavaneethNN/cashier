"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getSession } from "@/lib/auth/dal";
import { verifyPassword } from "@/lib/auth/password";
import { clearFailures, loginBuckets, recordFailure, retryAfterSeconds } from "@/lib/auth/rate-limit";
import { endSession, startSession } from "@/lib/auth/session";
import { homePath } from "@/lib/auth/token";

export type LoginState = { error?: string; username?: string };

const INVALID = "Invalid username or password.";
const INVALID_STAFF = "Wrong Staff ID or PIN.";
const STAFF_ID = /^\d{4}$/;

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const rawUsername = formData.get("username");
  const password = formData.get("password");
  const username = typeof rawUsername === "string" ? rawUsername.trim().toLowerCase() : "";

  if (!username || typeof password !== "string" || !password) {
    return { error: "Enter your username and password.", username };
  }
  // Staff sign in with a 4-digit Staff ID and a 4-digit PIN; the admin with a username and password.
  const isStaffId = STAFF_ID.test(username);
  const invalid = isStaffId ? INVALID_STAFF : INVALID;
  if (username.length > 50 || password.length > 200) return { error: invalid, username };
  if (isStaffId && !STAFF_ID.test(password)) return { error: invalid, username };

  const buckets = loginBuckets(await clientIp(), username);
  // Throttle check and account lookup are independent: run them together.
  const [wait, [account]] = await Promise.all([
    retryAfterSeconds(buckets),
    db
      .select({
        id: users.id,
        passwordHash: users.passwordHash,
        role: users.role,
        isActive: users.isActive,
      })
      .from(users)
      .where(eq(users.username, username))
      .limit(1),
  ]);
  if (wait > 0) {
    return { error: `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} minute(s).`, username };
  }

  const passwordOk = await verifyPassword(password, account?.passwordHash);
  if (!account || !passwordOk) {
    await recordFailure(buckets);
    return { error: invalid, username };
  }
  if (!account.isActive) {
    return { error: "This account is disabled. Please contact the administrator.", username };
  }

  const payload = { role: account.role };
  await Promise.all([
    clearFailures(buckets),
    startSession(account.id, payload),
    audit({ userId: account.id, action: "LOGIN", entityType: "user", entityId: account.id }),
  ]);

  redirect(homePath(payload));
}

export async function logout(): Promise<void> {
  const session = await getSession();
  await Promise.all([
    endSession(),
    session ? audit({ userId: session.userId, action: "LOGOUT", entityType: "user", entityId: session.userId }) : null,
  ]);
  redirect("/login");
}
