"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, ne, or } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db, withTransaction } from "@/db";
import { sessions, users } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { audit, auditStatement } from "@/lib/audit";
import type { Role } from "@/db/schema";
import { type AdminSession, assertAdmin, assertPinAccount } from "@/lib/auth/dal";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { revokeUserSessions } from "@/lib/auth/session";
import { isStaffAccount } from "@/lib/data/staff-filter";
import { canManageRole, pinSetByAdmin, ROLE_LABEL } from "@/lib/roles";
import { autoStaffIds, staffIdClashes } from "@/lib/staff-ids";
import {
  fieldErrorsOf,
  pinSchema,
  staffIdSchema,
  staffNameSchema,
  staffRoleSchema,
  uuidSchema,
} from "@/lib/validation";

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(result.error));
  return result.data;
}

type AccountRole = "TL" | "ASSOCIATE" | "DUTY_OFFICER" | "STORE";

/** Accounts this session may manage: the admin manages everyone but itself; a duty officer TLs, associates and the store person. */
const manageable = (session: AdminSession) => (session.role === "ADMIN" ? ne(users.role, "ADMIN") : or(isStaffAccount(), eq(users.role, "STORE"))!);

/** Refuses a change a duty officer may not make (to or of a duty officer). */
function checkManage(session: AdminSession, ...roles: Role[]) {
  if (roles.some((r) => !canManageRole(session.role, r))) throw new UserError("Only the admin can add or change duty officers.");
}

/* ---------------------------------------------------------------- */
/* Admin: staff accounts                                             */
/* ---------------------------------------------------------------- */

/** Most people added in one go. */
const MAX_ADD = 50;

/** A person's Staff ID: their Vista user ID, or blank to get one automatically. */
const newStaffIdSchema = z.union([z.literal("").transform(() => null), staffIdSchema], { error: "Vista ID must be 4 digits, or blank for an automatic one" });
const addSchema = z.object({
  people: z
    .array(z.object({ fullName: staffNameSchema, username: newStaffIdSchema.optional().transform((v) => v ?? null), role: staffRoleSchema }))
    .min(1, "Add at least one person")
    .max(MAX_ADD, `Add at most ${MAX_ADD} people at a time`),
});

export type AddedStaff = { fullName: string; username: string; role: AccountRole };

/**
 * Adds TLs, associates and (the admin only) duty officers, any number at once (all or none). Each person's Staff ID
 * is their Vista user ID, so they sign in to both with the same number; a blank one gets an automatic ID
 * (autoStaffIds: 8001 upwards, numbers Vista doesn't give). No PIN is made; each person chooses their own the first
 * time they sign in. Field errors are keyed `people.<row>.<field>`.
 */
export async function addStaff(input: z.input<typeof addSchema>): Promise<ActionResult<{ added: AddedStaff[] }>> {
  return runAction(async () => {
    const session = await assertAdmin();
    const { people } = parse(addSchema, input);
    checkManage(session, ...people.map((p) => p.role));
    const typed = people.flatMap((p, i) => (p.username ? [{ i, id: p.username }] : []));
    const taken = new Set((await db.select({ username: users.username }).from(users)).map((t) => t.username));
    const typedClashes = staffIdClashes(typed.map((t) => t.id), taken);
    if (typedClashes.size > 0)
      throw new UserError(
        typedClashes.size === 1 ? "A Vista ID is already in use. Change it and try again." : "Some Vista IDs cannot be used. Change them and try again.",
        Object.fromEntries([...typedClashes].map(([k, message]) => [`people.${typed[k].i}.username`, message])),
      );
    // Blank IDs: automatic ones, never one already in use or typed for someone else in this list.
    const auto = autoStaffIds([...taken, ...typed.map((t) => t.id)], people.length - typed.length);
    if (auto.length < people.length - typed.length) throw new UserError("No free Staff ID is left for an automatic one.");
    const ids = people.map((p) => p.username ?? auto.shift()!);

    const rows = people.map((p, i) => ({ id: randomUUID(), username: ids[i], fullName: p.fullName, role: p.role, passwordHash: null }));
    // One transaction: everyone is added, or nobody (e.g. an ID taken a moment ago).
    await atomic([
      db.insert(users).values(rows),
      auditStatement(
        rows.map((r) => ({
          userId: session.userId,
          action: "STAFF_CREATED" as const,
          entityType: "user" as const,
          entityId: r.id,
          newValue: { fullName: r.fullName, username: r.username, role: r.role },
        })),
      ),
    ]);
    refresh();
    return { ok: true, data: { added: rows.map((r) => ({ fullName: r.fullName, username: r.username, role: r.role })) } };
  });
}

const updateSchema = z.object({ userId: uuidSchema, fullName: staffNameSchema, role: staffRoleSchema, username: staffIdSchema.optional() });

export async function updateStaff(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const data = parse(updateSchema, input);
    const [current] = await db
      .select({ fullName: users.fullName, role: users.role, username: users.username })
      .from(users)
      .where(and(eq(users.id, data.userId), ne(users.role, "ADMIN")));
    if (!current) throw new UserError("Staff member not found.");
    checkManage(session, current.role, data.role);
    const username = data.username ?? current.username;
    if (current.fullName === data.fullName && current.role === data.role && current.username === username) throw new UserError("Nothing changed.");
    if (username !== current.username) {
      const [clash] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.username, username));
      if (clash) throw new UserError("That Staff ID is already in use.", { username: `Already used by ${clash.fullName}` });
    }

    await db
      .update(users)
      .set({ fullName: data.fullName, role: data.role, username })
      .where(and(eq(users.id, data.userId), manageable(session)));
    // The role is part of the signed session; sign them in again so their access matches.
    if (current.role !== data.role) await revokeUserSessions(data.userId);
    await audit({
      userId: session.userId,
      action: "STAFF_UPDATED",
      entityType: "user",
      entityId: data.userId,
      oldValue: current,
      newValue: { fullName: data.fullName, role: data.role, username },
    });
    refresh();
    const idNote = username !== current.username ? ` Their Staff ID is now ${username}; they sign in with it and their same PIN.` : "";
    return { ok: true, message: `${data.fullName} saved (${ROLE_LABEL[data.role]}).${idNote}` };
  });
}

const idSchema = z.object({ userId: uuidSchema });

/**
 * Clears PINs (no new PIN is made) and signs those people out; each chooses a new PIN at
 * their next sign-in. Audited per person. Returns who was reset.
 */
async function clearPins(adminId: string, where: ReturnType<typeof and>) {
  return withTransaction(async (tx) => {
    const reset = await tx
      .update(users)
      .set({ passwordHash: null, passwordChangedAt: new Date() })
      .where(where)
      .returning({ id: users.id, username: users.username, fullName: users.fullName });
    if (reset.length > 0) {
      await tx.delete(sessions).where(inArray(sessions.userId, reset.map((r) => r.id)));
      await audit(
        reset.map((r) => ({
          userId: adminId,
          action: "PIN_RESET" as const,
          entityType: "user" as const,
          entityId: r.id,
          newValue: { fullName: r.fullName, username: r.username },
        })),
        tx,
      );
    }
    return reset;
  });
}

/** Resets a staff member's PIN: it is cleared and they choose a new one at their next sign-in. */
export async function resetStaffPin(input: z.input<typeof idSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const { userId } = parse(idSchema, input);
    const [account] = await db
      .select({ fullName: users.fullName, role: users.role })
      .from(users)
      .where(and(eq(users.id, userId), ne(users.role, "ADMIN")));
    if (!account) throw new UserError("Staff member not found.");
    checkManage(session, account.role);
    await clearPins(session.userId, and(eq(users.id, userId), manageable(session)));
    refresh();
    return { ok: true, message: `${account.fullName}'s PIN reset` };
  });
}

const officerPinSchema = z.object({ userId: uuidSchema, pin: pinSchema });

/**
 * The admin sets a duty officer's or the store person's PIN (first PIN, or a replacement;
 * a duty officer may set the store person's). They change closing figures, so unlike staff
 * they never claim a PIN themselves at sign-in; they can change it afterwards. Their other
 * devices are signed out.
 */
export async function setOfficerPin(input: z.input<typeof officerPinSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const { userId, pin } = parse(officerPinSchema, input);
    const [target] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
    if (!target || !pinSetByAdmin(target.role)) throw new UserError("Only a duty officer's or the store person's PIN is set here.");
    checkManage(session, target.role);
    const passwordHash = await hashPassword(pin);
    const done = await withTransaction(async (tx) => {
      const [account] = await tx
        .update(users)
        .set({ passwordHash, passwordChangedAt: new Date() })
        .where(and(eq(users.id, userId), eq(users.role, target.role)))
        .returning({ id: users.id, username: users.username, fullName: users.fullName });
      if (!account) return null;
      await tx.delete(sessions).where(eq(sessions.userId, account.id));
      await audit(
        { userId: session.userId, action: "PIN_RESET", entityType: "user", entityId: account.id, newValue: { fullName: account.fullName, username: account.username, setByAdmin: true } },
        tx,
      );
      return account;
    });
    if (!done) throw new UserError("Account not found.");
    refresh();
    return { ok: true, message: `${done.fullName}'s PIN set. Tell them the PIN; they can change it after signing in.` };
  });
}

/** Resets every staff member's PIN (all TLs and associates who have one; duty officers keep theirs). */
export async function resetAllStaffPins(): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const reset = await clearPins(session.userId, and(isStaffAccount(), isNotNull(users.passwordHash)));
    refresh();
    if (reset.length === 0) return { ok: true, message: "Nobody had a PIN to reset." };
    return {
      ok: true,
      message: `${reset.length} PIN${reset.length === 1 ? "" : "s"} reset`,
    };
  });
}

const activeSchema = z.object({ userId: uuidSchema, isActive: z.boolean() });

export async function setStaffActive(input: z.input<typeof activeSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const data = parse(activeSchema, input);
    const [current] = await db
      .select({ role: users.role })
      .from(users)
      .where(and(eq(users.id, data.userId), ne(users.role, "ADMIN")));
    if (!current) throw new UserError("Staff member not found.");
    checkManage(session, current.role);
    const [account] = await db
      .update(users)
      .set({ isActive: data.isActive })
      .where(and(eq(users.id, data.userId), manageable(session)))
      .returning({ username: users.username, fullName: users.fullName });
    if (!account) throw new UserError("Staff member not found.");
    if (!data.isActive) await revokeUserSessions(data.userId);
    await audit({
      userId: session.userId,
      action: data.isActive ? "ACCOUNT_ACTIVATED" : "ACCOUNT_DEACTIVATED",
      entityType: "user",
      entityId: data.userId,
      oldValue: { isActive: !data.isActive },
      newValue: { ...account, isActive: data.isActive },
    });
    refresh();
    return { ok: true, message: `${account.fullName} ${data.isActive ? "enabled" : "disabled"}.` };
  });
}

/* ---------------------------------------------------------------- */
/* Staff: own PIN                                                    */
/* ---------------------------------------------------------------- */

const ownPinSchema = z
  .object({ current: z.string().regex(/^\d{4}$/, "Enter your current 4-digit PIN"), pin: pinSchema })
  .refine((v) => v.current !== v.pin, { path: ["pin"], message: "Choose a different PIN" });

/** A TL, associate or duty officer changes their PIN; their other devices are signed out. */
export async function changeOwnPin(input: z.input<typeof ownPinSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPinAccount();
    const data = parse(ownPinSchema, input);
    const [me] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, session.userId));
    if (!(await verifyPassword(data.current, me?.hash))) {
      throw new UserError("Current PIN is incorrect.", { current: "Incorrect PIN" });
    }
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(data.pin), passwordChangedAt: new Date() })
      .where(eq(users.id, session.userId));
    await revokeUserSessions(session.userId, session.sessionId);
    await audit({ userId: session.userId, action: "PIN_CHANGED", entityType: "user", entityId: session.userId });
    return { ok: true, message: "PIN changed. Your other devices were signed out." };
  });
}
