"use server";

import { and, eq, isNull, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, withTransaction } from "@kg/db";
import { qrPushSubscriptions, roles, users } from "@kg/db/schema";
import { audit } from "@kg/core/audit";
import { getSession, accessColumns } from "@/lib/auth/dal";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { clearFailures, loginBuckets, pinSetupBuckets, recordFailure, retryAfterSeconds, staffLookupBuckets } from "@/lib/auth/rate-limit";
import { endSession, startSession } from "@/lib/auth/session";
import { type Access, cleanAccess, homePath, pinSetByAdmin } from "@/lib/permissions";
import { pinSchema } from "@/lib/validation";

export type LoginState = {
  error?: string;
  username?: string;
  /**
   * The Staff ID has no PIN yet (new, or reset by the admin): the person chooses one.
   * `confirm`: the PIN just typed is acceptable; type it again to confirm.
   */
  setup?: { confirm: boolean };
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
        login: users.role,
        isActive: users.isActive,
        access: accessColumns,
      })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(eq(users.username, username))
      .limit(1),
  ]);
  if (wait > 0) return tooMany(wait, username);

  const access = account ? cleanAccess(account.access) : null;
  // Office areas, cash and QR orders: the first PIN comes from an admin, never from whoever types the ID first.
  if (isStaffId && account && access && account.isActive && pinSetByAdmin(access) && account.passwordHash === null) {
    return { error: PIN_NOT_SET, username };
  }
  if (isStaffId && account && access && account.isActive && account.login !== "ADMIN" && account.passwordHash === null) {
    const setupBuckets = pinSetupBuckets(ip, username);
    const setupWait = await retryAfterSeconds(setupBuckets);
    if (setupWait > 0) return tooMany(setupWait, username);
    return choosePin({ userId: account.id, username, access }, password, formData.get("confirm"), setupBuckets);
  }

  const passwordOk = await verifyPassword(password, account?.passwordHash);
  if (!account || !access || !passwordOk) {
    await recordFailure(buckets);
    return { error: invalid, username };
  }
  if (!account.isActive) {
    return { error: "This account is disabled. Please contact the administrator.", username };
  }

  await Promise.all([
    clearFailures(buckets),
    startSession(account.id),
    audit({ userId: account.id, action: "LOGIN", entityType: "user", entityId: account.id }),
  ]);

  redirect(homePath(access));
}

export type StaffIdCheck = { ok: true; hasPin: boolean } | { ok: false; error: string };

/**
 * Step one of staff sign-in: is this Staff ID right, and must a PIN be chosen?
 * Runs while the PIN is already being typed and never returns a name.
 * Every lookup is throttled per IP.
 */
export async function checkStaffId(rawId: unknown): Promise<StaffIdCheck> {
  const id = typeof rawId === "string" ? rawId.trim() : "";
  if (!STAFF_ID.test(id)) return { ok: false, error: "A Staff ID has 4 digits." };
  const buckets = staffLookupBuckets(await clientIp());
  const wait = await retryAfterSeconds(buckets);
  if (wait > 0) return { ok: false, error: tooMany(wait, id).error! };
  const [[account]] = await Promise.all([
    db
      .select({ login: users.role, isActive: users.isActive, hasPin: sql<boolean>`${users.passwordHash} IS NOT NULL`, access: accessColumns })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(eq(users.username, id))
      .limit(1),
    recordFailure(buckets),
  ]);
  if (!account || account.login === "ADMIN") return { ok: false, error: `No staff member has Staff ID ${id}. Check the number and try again.` };
  if (!account.isActive) return { ok: false, error: "This account is disabled. Please contact the administrator." };
  if (pinSetByAdmin(cleanAccess(account.access)) && !account.hasPin) return { ok: false, error: PIN_NOT_SET };
  return { ok: true, hasPin: account.hasPin };
}

const PIN_NOT_SET = "Your PIN hasn't been set yet. Ask the admin to set it.";

function tooMany(waitSeconds: number, username: string): LoginState {
  return { error: `Too many failed attempts. Try again in ${Math.ceil(waitSeconds / 60)} minute(s).`, username };
}

/**
 * First sign-in (or after a PIN reset): the person chooses their own PIN (any 4 digits),
 * then types it again to confirm; the PIN is saved only if the account still has none, and they are signed in.
 * Every request counts towards the throttle (`pinSetupBuckets`), including one that sends
 * the PIN and its confirmation together, so Staff IDs cannot be probed or claimed freely.
 */
async function choosePin(
  { userId, username, access }: { userId: string; username: string; access: Access },
  pin: string,
  confirm: FormDataEntryValue | null,
  buckets: ReturnType<typeof loginBuckets>,
): Promise<LoginState> {
  const again = (error?: string): LoginState => ({ username, setup: { confirm: false }, ...(error ? { error } : {}) });
  await recordFailure(buckets);

  const valid = pinSchema.safeParse(pin);
  if (!valid.success) {
    return again(`${valid.error.issues[0]?.message ?? "Choose another PIN"}. Choose another PIN.`);
  }
  if (typeof confirm !== "string" || confirm === "") {
    return { username, setup: { confirm: true } };
  }
  if (confirm !== pin) {
    return again("The two PINs were different. Choose your PIN again.");
  }

  const passwordHash = await hashPassword(pin);
  const saved = await withTransaction(async (tx) => {
    const [saved] = await tx
      .update(users)
      .set({ passwordHash, passwordChangedAt: new Date() })
      .where(and(eq(users.id, userId), isNull(users.passwordHash), eq(users.isActive, true)))
      .returning({ id: users.id });
    if (saved) await audit({ userId: saved.id, action: "PIN_SET", entityType: "user", entityId: saved.id }, tx);
    return saved;
  });
  if (!saved) return { username, error: "This Staff ID already has a PIN. Sign in with it, or ask the admin to reset it." };

  await Promise.all([clearFailures(buckets), startSession(saved.id), audit({ userId: saved.id, action: "LOGIN", entityType: "user", entityId: saved.id })]);
  redirect(homePath(access));
}

/** Signs out. `alertsEndpoint`: this phone's QR order alerts, which stop with it. */
export async function logout(alertsEndpoint?: string): Promise<void> {
  const session = await getSession();
  await Promise.all([
    endSession(),
    session ? audit({ userId: session.userId, action: "LOGOUT", entityType: "user", entityId: session.userId }) : null,
    session && typeof alertsEndpoint === "string"
      ? db
          .delete(qrPushSubscriptions)
          .where(and(eq(qrPushSubscriptions.endpoint, alertsEndpoint.slice(0, 1000)), eq(qrPushSubscriptions.userId, session.userId)))
      : null,
  ]);
  redirect("/login");
}
