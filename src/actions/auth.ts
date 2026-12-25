"use server";

import { and, eq, isNull, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getSession } from "@/lib/auth/dal";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { clearFailures, loginBuckets, pinSetupBuckets, recordFailure, retryAfterSeconds, staffLookupBuckets } from "@/lib/auth/rate-limit";
import { endSession, startSession } from "@/lib/auth/session";
import { homePath } from "@/lib/auth/token";
import { pinSetByAdmin } from "@/lib/roles";
import { pinSchema } from "@/lib/validation";

export type LoginState = {
  error?: string;
  username?: string;
  /**
   * The Staff ID has no PIN yet (new, or reset by the admin): the person chooses one.
   * `confirm`: the PIN just typed is acceptable; type it again to confirm.
   */
  setup?: { name: string; confirm: boolean };
};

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

  const ip = await clientIp();
  const buckets = loginBuckets(ip, username);
  // Throttle check and account lookup are independent: run them together.
  const [wait, [account]] = await Promise.all([
    retryAfterSeconds(buckets),
    db
      .select({
        id: users.id,
        passwordHash: users.passwordHash,
        role: users.role,
        isActive: users.isActive,
        fullName: users.fullName,
      })
      .from(users)
      .where(eq(users.username, username))
      .limit(1),
  ]);
  if (wait > 0) return tooMany(wait, username);

  // Duty officers and the store person change closing figures: their first PIN comes from the admin, never from whoever types the ID first.
  if (isStaffId && account && account.isActive && pinSetByAdmin(account.role) && account.passwordHash === null) {
    return { error: OFFICER_NO_PIN, username };
  }
  if (isStaffId && account && account.isActive && account.role !== "ADMIN" && account.passwordHash === null) {
    const setupBuckets = pinSetupBuckets(ip, username);
    const setupWait = await retryAfterSeconds(setupBuckets);
    if (setupWait > 0) return tooMany(setupWait, username);
    return choosePin({ userId: account.id, name: firstName(account.fullName), username }, password, formData.get("confirm"), setupBuckets);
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

export type StaffIdCheck = { ok: true; name: string; hasPin: boolean } | { ok: false; error: string };

/**
 * Step one of staff sign-in: is this Staff ID right? Shows only the first name
 * (and whether a PIN must be chosen), so the person can confirm it is them
 * before typing their PIN. Every lookup is throttled per IP.
 */
export async function checkStaffId(rawId: unknown): Promise<StaffIdCheck> {
  const id = typeof rawId === "string" ? rawId.trim() : "";
  if (!STAFF_ID.test(id)) return { ok: false, error: "A Staff ID has 4 digits." };
  const buckets = staffLookupBuckets(await clientIp());
  const wait = await retryAfterSeconds(buckets);
  if (wait > 0) return { ok: false, error: tooMany(wait, id).error! };
  const [[account]] = await Promise.all([
    db
      .select({ role: users.role, isActive: users.isActive, fullName: users.fullName, hasPin: sql<boolean>`${users.passwordHash} IS NOT NULL` })
      .from(users)
      .where(eq(users.username, id))
      .limit(1),
    recordFailure(buckets),
  ]);
  if (!account || account.role === "ADMIN") return { ok: false, error: `No staff member has Staff ID ${id}. Check the number and try again.` };
  if (!account.isActive) return { ok: false, error: "This account is disabled. Please contact the administrator." };
  if (pinSetByAdmin(account.role) && !account.hasPin) return { ok: false, error: OFFICER_NO_PIN };
  return { ok: true, name: firstName(account.fullName), hasPin: account.hasPin };
}

const OFFICER_NO_PIN = "Your PIN hasn't been set yet. Ask the admin to set it.";

function tooMany(waitSeconds: number, username: string): LoginState {
  return { error: `Too many failed attempts. Try again in ${Math.ceil(waitSeconds / 60)} minute(s).`, username };
}

/** Only the first name is shown before sign-in, so typing a Staff ID doesn't reveal a full name. */
function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "there";
}

/**
 * First sign-in (or after a PIN reset): the person chooses their own PIN (any 4 digits),
 * then types it again to confirm; the PIN is saved only if the account still has none, and they are signed in.
 * Every request counts towards the throttle (`pinSetupBuckets`), including one that sends
 * the PIN and its confirmation together, so Staff IDs cannot be probed or claimed freely.
 */
async function choosePin(
  { userId, name, username }: { userId: string; name: string; username: string },
  pin: string,
  confirm: FormDataEntryValue | null,
  buckets: ReturnType<typeof loginBuckets>,
): Promise<LoginState> {
  const again = (error?: string): LoginState => ({ username, setup: { name, confirm: false }, ...(error ? { error } : {}) });
  await recordFailure(buckets);

  const valid = pinSchema.safeParse(pin);
  if (!valid.success) {
    return again(`${valid.error.issues[0]?.message ?? "Choose another PIN"}. Choose another PIN.`);
  }
  if (typeof confirm !== "string" || confirm === "") {
    return { username, setup: { name, confirm: true } };
  }
  if (confirm !== pin) {
    return again("The two PINs were different. Choose your PIN again.");
  }

  const [saved] = await db
    .update(users)
    .set({ passwordHash: await hashPassword(pin), passwordChangedAt: new Date() })
    .where(and(eq(users.id, userId), isNull(users.passwordHash), eq(users.isActive, true)))
    .returning({ id: users.id, role: users.role });
  if (!saved) return { username, error: "This Staff ID already has a PIN. Sign in with it, or ask the admin to reset it." };

  const payload = { role: saved.role };
  await Promise.all([
    clearFailures(buckets),
    startSession(saved.id, payload),
    audit([
      { userId: saved.id, action: "PIN_SET", entityType: "user", entityId: saved.id },
      { userId: saved.id, action: "LOGIN", entityType: "user", entityId: saved.id },
    ]),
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
