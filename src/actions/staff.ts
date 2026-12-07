"use server";

import { randomInt } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@/db";
import { sections, staffTeams, users } from "@/db/schema";
import { teamSections } from "@/lib/allocation";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { audit } from "@/lib/audit";
import { assertAdmin, assertStaff } from "@/lib/auth/dal";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { revokeUserSessions } from "@/lib/auth/session";
import {
  fieldErrorsOf,
  isWeakPin,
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

/** A random 4-digit PIN that is not trivially guessable. */
function newPin(): string {
  for (;;) {
    const pin = String(randomInt(0, 10_000)).padStart(4, "0");
    if (!isWeakPin(pin)) return pin;
  }
}

const roleName = (role: "TL" | "ASSOCIATE") => (role === "TL" ? "TL" : "Associate");

const teamsSchema = z.array(uuidSchema).max(4).default([]);

/** Checks the chosen teams (Lobby / Gold) and returns their names. Associates belong to one team; a TL may lead both. */
async function checkTeams(teams: string[], role: "TL" | "ASSOCIATE"): Promise<string[]> {
  const unique = [...new Set(teams)];
  if (role === "ASSOCIATE" && unique.length > 1) throw new UserError("An associate belongs to one team.", { teams: "Choose one team" });
  const all = await db.select({ id: sections.id, slug: sections.slug, name: sections.name }).from(sections);
  const valid = teamSections(all);
  const names = unique.map((id) => valid.find((t) => t.section.id === id)?.section.name);
  if (names.some((n) => !n)) throw new UserError("Unknown team.", { teams: "Unknown team" });
  return names as string[];
}

/** Replaces a person's teams (statements for `atomic`). */
const writeTeams = (userId: string, teams: string[]) => [
  db.delete(staffTeams).where(eq(staffTeams.userId, userId)),
  ...(teams.length ? [db.insert(staffTeams).values([...new Set(teams)].map((sectionId) => ({ userId, sectionId })))] : []),
];

/* ---------------------------------------------------------------- */
/* Admin: staff accounts                                             */
/* ---------------------------------------------------------------- */

const createSchema = z.object({ fullName: staffNameSchema, username: staffIdSchema, role: staffRoleSchema, teams: teamsSchema });

/** Adds a TL or associate. Returns the generated PIN once — it is never shown again. */
export async function createStaff(input: z.input<typeof createSchema>): Promise<ActionResult<{ pin: string }>> {
  return runAction(async () => {
    const session = await assertAdmin();
    const data = parse(createSchema, input);
    const teamNames = await checkTeams(data.teams, data.role);
    const pin = newPin();
    const [created] = await db
      .insert(users)
      .values({ username: data.username, fullName: data.fullName, role: data.role, passwordHash: await hashPassword(pin) })
      .onConflictDoNothing({ target: users.username })
      .returning({ id: users.id });
    if (!created) throw new UserError("That Staff ID is already taken.", { username: "Already in use" });
    if (data.teams.length) await atomic(writeTeams(created.id, data.teams));
    await audit({
      userId: session.userId,
      action: "STAFF_CREATED",
      entityType: "user",
      entityId: created.id,
      newValue: { fullName: data.fullName, username: data.username, role: data.role, teams: teamNames },
    });
    refresh();
    return { ok: true, data: { pin } };
  });
}

const updateSchema = z.object({ userId: uuidSchema, fullName: staffNameSchema, role: staffRoleSchema, teams: teamsSchema });

export async function updateStaff(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const data = parse(updateSchema, input);
    const [current] = await db
      .select({ fullName: users.fullName, role: users.role })
      .from(users)
      .where(and(eq(users.id, data.userId), ne(users.role, "ADMIN")));
    if (!current) throw new UserError("Staff member not found.");
    const teamNames = await checkTeams(data.teams, data.role);
    const before = await db.select({ sectionId: staffTeams.sectionId }).from(staffTeams).where(eq(staffTeams.userId, data.userId));
    const sameTeams = before.map((t) => t.sectionId).sort().join() === [...new Set(data.teams)].sort().join();
    if (current.fullName === data.fullName && current.role === data.role && sameTeams) throw new UserError("Nothing changed.");

    await atomic([
      db.update(users).set({ fullName: data.fullName, role: data.role }).where(eq(users.id, data.userId)),
      ...writeTeams(data.userId, data.teams),
    ]);
    // The role is part of the signed session; sign them in again so TL access matches.
    if (current.role !== data.role) await revokeUserSessions(data.userId);
    await audit({
      userId: session.userId,
      action: "STAFF_UPDATED",
      entityType: "user",
      entityId: data.userId,
      oldValue: current,
      newValue: { fullName: data.fullName, role: data.role, teams: teamNames },
    });
    refresh();
    return { ok: true, message: `${data.fullName} saved (${roleName(data.role)}).` };
  });
}

const idSchema = z.object({ userId: uuidSchema });

/** New random PIN for a staff member; signs out their devices. Returns the PIN once. */
export async function resetStaffPin(input: z.input<typeof idSchema>): Promise<ActionResult<{ pin: string }>> {
  return runAction(async () => {
    const session = await assertAdmin();
    const { userId } = parse(idSchema, input);
    const pin = newPin();
    const [account] = await db
      .update(users)
      .set({ passwordHash: await hashPassword(pin), passwordChangedAt: new Date() })
      .where(and(eq(users.id, userId), ne(users.role, "ADMIN")))
      .returning({ username: users.username, fullName: users.fullName });
    if (!account) throw new UserError("Staff member not found.");
    await revokeUserSessions(userId);
    await audit({ userId: session.userId, action: "PIN_RESET", entityType: "user", entityId: userId, newValue: account });
    refresh();
    return { ok: true, data: { pin } };
  });
}

const activeSchema = z.object({ userId: uuidSchema, isActive: z.boolean() });

export async function setStaffActive(input: z.input<typeof activeSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const data = parse(activeSchema, input);
    const [account] = await db
      .update(users)
      .set({ isActive: data.isActive })
      .where(and(eq(users.id, data.userId), ne(users.role, "ADMIN")))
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

/** A TL or associate changes their PIN; their other devices are signed out. */
export async function changeOwnPin(input: z.input<typeof ownPinSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStaff();
    const data = parse(ownPinSchema, input);
    if (data.pin === session.username) throw new UserError("Your PIN cannot be your Staff ID.", { pin: "Same as Staff ID" });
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
