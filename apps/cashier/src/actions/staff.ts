"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db, type Tx, withTransaction } from "@kg/db";
import { qrPushSubscriptions, roles, sessions, users } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { audit, auditStatement } from "@kg/core/audit";
import { accessColumns, assertPermission, assertPinAccount, assertSuper, type Session } from "@/lib/auth/dal";
import { checkCurrentSecret } from "@/lib/auth/current-secret";
import { hashPassword } from "@/lib/auth/password";
import { clearAccountLocks } from "@/lib/auth/rate-limit";
import { revokeSessionsStatement } from "@/lib/auth/session";
import { getRoles, type RoleView } from "@/lib/data/roles";
import { accessAuditValue, loadSectionNames } from "@/lib/data/access-audit";
import { accessVersion, getStaffAccounts } from "@/lib/data/accounts";
import { type Access, canManageRole, changesFrom, cleanAccess, cleanChanges, countChanges, pinSetByAdmin } from "@/lib/permissions";
import { autoStaffIds, staffIdClashes } from "@/lib/staff-ids";
import { fieldErrorsOf, pinSchema, roleIdSchema, staffIdSchema, staffNameSchema, uuidSchema } from "@/lib/validation";

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(result.error));
  return result.data;
}

/** The username-and-password account is never managed here (so there is always a super admin). */
const notLoginAccount = ne(users.role, "ADMIN");

/** An account with its role, as it is now. */
async function accountOf(userId: string) {
  const [row] = await db
    .select({ id: users.id, fullName: users.fullName, username: users.username, roleId: roles.id, roleName: roles.name, access: accessColumns })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.id, userId), notLoginAccount));
  if (!row) throw new UserError("Staff member not found.");
  return { ...row, access: cleanAccess(row.access), changes: cleanChanges(row.access.changes), stored: row.access.changes };
}

/** That account, only while its role and own permissions are still the ones that were checked. */
const unchanged = (a: { id: string; roleId: string; stored: unknown }) =>
  and(
    eq(users.id, a.id),
    notLoginAccount,
    eq(users.roleId, a.roleId),
    sql`${users.accessChanges} IS NOT DISTINCT FROM ${a.stored == null ? null : JSON.stringify(a.stored)}::jsonb`,
  );

/**
 * Refuses what this session may not do: change their own account, or (unless a super admin)
 * manage or give a role that can itself edit staff.
 */
function checkManage(session: Session, target: { id: string | null; access: Access }) {
  if (target.id === session.userId) throw new UserError("You cannot change your own account here. Ask another super admin.");
  if (!canManageRole(session.access, target.access))
    throw new UserError("Only a super admin can add or change people whose role can edit staff, or opens something your role does not.");
}

async function roleById(id: string): Promise<RoleView> {
  const role = (await getRoles()).find((r) => r.id === id);
  if (!role) throw new UserError("That role no longer exists. Reload the page.");
  return role;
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
    .array(z.object({ fullName: staffNameSchema, username: newStaffIdSchema.optional().transform((v) => v ?? null), roleId: roleIdSchema }))
    .min(1, "Add at least one person")
    .max(MAX_ADD, `Add at most ${MAX_ADD} people at a time`),
});

export type AddedStaff = { fullName: string; username: string; roleName: string; adminSetsPin: boolean };

/**
 * Adds people, any number at once (all or none), each with a role this session may give. Each person's Staff ID
 * is their Vista user ID, so they sign in to both with the same number; a blank one gets an automatic ID
 * (autoStaffIds: 8001 upwards, numbers Vista doesn't give). No PIN is made: people with only
 * counting work choose their own the first time they sign in; for the others an admin sets it (`pinSetByAdmin`). Field errors are keyed `people.<row>.<field>`.
 */
export async function addStaff(input: z.input<typeof addSchema>): Promise<ActionResult<{ added: AddedStaff[] }>> {
  return runAction(async () => {
    const session = await assertPermission("staff");
    const { people } = parse(addSchema, input);
    const roleOf = new Map((await getRoles()).map((r) => [r.id, r]));
    for (const p of people) {
      const role = roleOf.get(p.roleId);
      if (!role) throw new UserError("A role no longer exists. Reload the page.");
      checkManage(session, { id: null, access: role.access });
    }
    const typed = people.flatMap((p, i) => (p.username ? [{ i, id: p.username }] : []));
    const taken = new Set((await db.select({ username: users.username }).from(users)).map((t) => t.username));
    const typedClashes = staffIdClashes(
      typed.map((t) => t.id),
      taken,
    );
    if (typedClashes.size > 0)
      throw new UserError(
        typedClashes.size === 1 ? "A Vista ID is already in use. Change it and try again." : "Some Vista IDs cannot be used. Change them and try again.",
        Object.fromEntries([...typedClashes].map(([k, message]) => [`people.${typed[k].i}.username`, message])),
      );
    // Blank IDs: automatic ones, never one already in use or typed for someone else in this list.
    const auto = autoStaffIds([...taken, ...typed.map((t) => t.id)], people.length - typed.length);
    if (auto.length < people.length - typed.length) throw new UserError("No free Staff ID is left for an automatic one.");
    const ids = people.map((p) => p.username ?? auto.shift()!);

    const rows = people.map((p, i) => ({ id: randomUUID(), username: ids[i], fullName: p.fullName, roleId: p.roleId, passwordHash: null }));
    // One transaction: everyone is added, or nobody (e.g. an ID taken a moment ago).
    await atomic([
      db.insert(users).values(rows),
      auditStatement(
        rows.map((r) => ({
          userId: session.userId,
          action: "STAFF_CREATED" as const,
          entityType: "user" as const,
          entityId: r.id,
          newValue: { fullName: r.fullName, username: r.username, role: roleOf.get(r.roleId)!.name },
        })),
      ),
    ]);
    refresh();
    return {
      ok: true,
      data: {
        added: rows.map((r) => {
          const role = roleOf.get(r.roleId)!;
          return { fullName: r.fullName, username: r.username, roleName: role.name, adminSetsPin: pinSetByAdmin(role.access) };
        }),
      },
    };
  });
}

const updateSchema = z.object({ userId: uuidSchema, fullName: staffNameSchema, roleId: roleIdSchema, username: staffIdSchema.optional() });

export async function updateStaff(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("staff");
    const data = parse(updateSchema, input);
    const current = await accountOf(data.userId);
    const role = await roleById(data.roleId);
    checkManage(session, current);
    checkManage(session, { id: null, access: role.access });
    // Their own permissions stay with a new role: together they mustn't open more than this session may give.
    if (role.access.isSuper === false) checkManage(session, { id: null, access: cleanAccess({ ...role.access, changes: current.changes }) });
    const username = data.username ?? current.username;
    if (current.fullName === data.fullName && current.roleId === role.id && current.username === username) throw new UserError("Nothing changed.");
    if (username !== current.username) {
      const [clash] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.username, username));
      if (clash) throw new UserError("That Staff ID is already in use.", { username: `Already used by ${clash.fullName}` });
    }

    const saved = await withTransaction(async (tx) => {
      const [saved] = await tx
        .update(users)
        // `role` is the old column, kept safe for the previous version; access comes from `roleId`, read on every request.
        .set({
          fullName: data.fullName,
          username,
          ...(current.roleId === role.id ? {} : { roleId: role.id, role: "ASSOCIATE" as const, ...(role.access.isSuper && { accessChanges: null }) }),
        })
        .where(unchanged(current))
        .returning({ id: users.id });
      if (!saved) return false;
      await audit(
        {
          userId: session.userId,
          action: "STAFF_UPDATED",
          entityType: "user",
          entityId: data.userId,
          oldValue: { fullName: current.fullName, role: current.roleName, username: current.username },
          newValue: { fullName: data.fullName, role: role.name, username },
        },
        tx,
      );
      return true;
    });
    // Someone changed their role or permissions a moment ago (the check above was made on the old one): nothing was saved.
    if (!saved) throw new UserError("This person was just changed by someone else. Reload the page and try again.");
    refresh();
    const idNote = username !== current.username ? ` Their Staff ID is now ${username}; they sign in with it and their same PIN.` : "";
    return { ok: true, message: `${data.fullName} saved (${role.name}).${idNote}` };
  });
}

const level = z.enum(["READ", "EDIT"]);
const personAccessSchema = z.object({
  userId: uuidSchema,
  /** The account and role as the form showed them (`accessVersion`). */
  base: z.string().max(80),
  permissions: z.record(z.string().max(40), level),
  countsStock: z.boolean(),
  teamLeader: z.boolean(),
  declaresCash: z.boolean(),
  locksStock: z.boolean(),
  cancelsOrders: z.boolean(),
  orderSections: z.array(uuidSchema).max(30),
});

/**
 * Sets what one person may do. Only what differs from their role is kept, so the rest goes on
 * following the role. Applies at their next tap. Super admins only.
 */
export async function saveStaffAccess(input: z.input<typeof personAccessSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const { userId, base, ...wanted } = parse(personAccessSchema, input);
    if (userId === session.userId) throw new UserError("You cannot change your own permissions. Ask another super admin.");
    const names = await loadSectionNames();
    if (wanted.orderSections.some((id) => !names.has(id))) throw new UserError("A section you picked no longer exists. Reload the page.");
    const saved = await withTransaction(async (tx) => {
      const [person] = await tx
        .select()
        .from(users)
        .where(and(eq(users.id, userId), notLoginAccount))
        .for("update");
      if (!person) throw new UserError("Staff member not found.");
      const [role] = await tx.select().from(roles).where(eq(roles.id, person.roleId)).for("share");
      if (role.isSuper) throw new UserError("A super admin already has full access.");
      if (base !== accessVersion(person.updatedAt, role.updatedAt))
        throw new UserError("This person or their role was just changed. Reload the page and try again.");
      const ofRole = cleanAccess(role);
      const changes = changesFrom(ofRole, cleanAccess({ ...wanted, isSuper: false, onRoster: ofRole.onRoster }));
      const before = cleanAccess({ ...role, changes: person.accessChanges });
      const after = cleanAccess({ ...role, changes });
      await tx.update(users).set({ accessChanges: changes, updatedAt: new Date() }).where(eq(users.id, userId));
      const about = { fullName: person.fullName, username: person.username, role: role.name };
      await audit(
        {
          userId: session.userId,
          action: "STAFF_PERMISSIONS",
          entityType: "user",
          entityId: userId,
          oldValue: { ...accessAuditValue(role.name, before, names), ...about },
          newValue: { ...accessAuditValue(role.name, after, names), ...about, ...(!changes && { followsRole: true }) },
        },
        tx,
      );
      return { name: person.fullName, role: role.name, count: countChanges(changes), needsPin: person.passwordHash === null && pinSetByAdmin(after) };
    });
    refresh();
    return {
      ok: true,
      message: `${saved.count === 0 ? `${saved.name} follows the ${saved.role} role.` : `${saved.name}'s permissions saved.`}${saved.needsPin ? " Set a PIN for them before they sign in." : ""}`,
    };
  });
}

/** Signs people out on every device, and stops QR order alerts to phones they turned them on for. */
async function signOutEverywhere(tx: Tx, userIds: string[]) {
  await tx.delete(sessions).where(inArray(sessions.userId, userIds));
  await tx.delete(qrPushSubscriptions).where(inArray(qrPushSubscriptions.userId, userIds));
}

const idSchema = z.object({ userId: uuidSchema });

/**
 * Clears PINs (no new PIN is made) and signs those people out; each chooses a new PIN at
 * their next sign-in. Audited per person. Returns who was reset.
 */
async function clearPins(adminId: string, where: ReturnType<typeof and>) {
  const reset = await withTransaction(async (tx) => {
    const reset = await tx
      .update(users)
      .set({ passwordHash: null, passwordChangedAt: new Date() })
      .where(where)
      .returning({ id: users.id, username: users.username, fullName: users.fullName });
    if (reset.length > 0) {
      await signOutEverywhere(
        tx,
        reset.map((r) => r.id),
      );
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
  // A fresh PIN starts with no sign-in lock left over from someone guessing the old one.
  await clearAccountLocks(reset.map((r) => r.username));
  return reset;
}

/** Resets a staff member's PIN: it is cleared and they choose a new one at their next sign-in. */
export async function resetStaffPin(input: z.input<typeof idSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("staff");
    const { userId } = parse(idSchema, input);
    const account = await accountOf(userId);
    checkManage(session, account);
    if (pinSetByAdmin(account.access)) throw new UserError("Set a PIN for this person instead: their role needs a PIN set by an admin.");
    await clearPins(session.userId, and(eq(users.id, userId), notLoginAccount));
    refresh();
    return { ok: true, message: `${account.fullName}'s PIN reset` };
  });
}

const staffPinSchema = z.object({ userId: uuidSchema, pin: pinSchema });

/**
 * An admin sets the PIN of someone whose role opens office areas, declares cash or changes QR
 * orders (first PIN, or a replacement). They never claim a PIN themselves at sign-in, where
 * anyone who knows their Staff ID could; they can change it afterwards. Their other devices are signed out.
 */
export async function setStaffPin(input: z.input<typeof staffPinSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("staff");
    const { userId, pin } = parse(staffPinSchema, input);
    const target = await accountOf(userId);
    checkManage(session, target);
    if (!pinSetByAdmin(target.access)) throw new UserError("This person chooses their own PIN. Reset it instead.");
    const passwordHash = await hashPassword(pin);
    const done = await withTransaction(async (tx) => {
      const [account] = await tx
        .update(users)
        .set({ passwordHash, passwordChangedAt: new Date() })
        .where(unchanged(target))
        .returning({ id: users.id, username: users.username, fullName: users.fullName });
      if (!account) return null;
      await signOutEverywhere(tx, [account.id]);
      await audit(
        {
          userId: session.userId,
          action: "PIN_RESET",
          entityType: "user",
          entityId: account.id,
          newValue: { fullName: account.fullName, username: account.username, setByAdmin: true },
        },
        tx,
      );
      return account;
    });
    if (!done) throw new UserError("This person was just changed by someone else. Reload the page and try again.");
    await clearAccountLocks([done.username]);
    refresh();
    return { ok: true, message: `${done.fullName}'s PIN set. Tell them the PIN; they can change it after signing in.` };
  });
}

/** Resets the PIN of everyone who chooses their own (see `pinSetByAdmin`; the others keep theirs). */
export async function resetAllStaffPins(): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("staff");
    const own = (await getStaffAccounts())
      .filter((s) => s.hasPin && s.id !== session.userId && !pinSetByAdmin(s.access) && canManageRole(session.access, s.access))
      .map((s) => s.id);
    const reset = own.length === 0 ? [] : await clearPins(session.userId, and(notLoginAccount, inArray(users.id, own), isNotNull(users.passwordHash)));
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
    const session = await assertPermission("staff");
    const data = parse(activeSchema, input);
    checkManage(session, await accountOf(data.userId));
    const account = await withTransaction(async (tx) => {
      const [account] = await tx
        .update(users)
        .set({ isActive: data.isActive })
        .where(and(eq(users.id, data.userId), notLoginAccount))
        .returning({ username: users.username, fullName: users.fullName });
      if (!account) return null;
      if (!data.isActive) await signOutEverywhere(tx, [data.userId]);
      await audit(
        {
          userId: session.userId,
          action: data.isActive ? "ACCOUNT_ACTIVATED" : "ACCOUNT_DEACTIVATED",
          entityType: "user",
          entityId: data.userId,
          oldValue: { isActive: !data.isActive },
          newValue: { ...account, isActive: data.isActive },
        },
        tx,
      );
      return account;
    });
    if (!account) throw new UserError("Staff member not found.");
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

/** Anyone with a PIN changes their own; their other devices are signed out. */
export async function changeOwnPin(input: z.input<typeof ownPinSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPinAccount();
    const data = parse(ownPinSchema, input);
    const [me] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, session.userId));
    await checkCurrentSecret(session.userId, data.current, me?.hash, "PIN");
    await atomic([
      db
        .update(users)
        .set({ passwordHash: await hashPassword(data.pin), passwordChangedAt: new Date() })
        .where(eq(users.id, session.userId)),
      revokeSessionsStatement(session.userId, session.sessionId),
      auditStatement({ userId: session.userId, action: "PIN_CHANGED", entityType: "user", entityId: session.userId }),
    ]);
    return { ok: true, message: "PIN changed. Your other devices were signed out." };
  });
}
