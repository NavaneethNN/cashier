"use server";

import { and, eq } from "drizzle-orm";
import { refresh, updateTag } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { sections, users } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { audit } from "@/lib/audit";
import { assertAdmin } from "@/lib/auth/dal";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { revokeUserSessions } from "@/lib/auth/session";
import { SECTIONS_TAG } from "@/lib/data/sections";
import { fieldErrorsOf, passwordSchema, sectionNameSchema, uuidSchema } from "@/lib/validation";

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(result.error));
  return result.data;
}

const newPassword = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

/* ---------------------------------------------------------------- */
/* Sections                                                          */
/* ---------------------------------------------------------------- */

const sectionSchema = z.object({ id: uuidSchema, name: sectionNameSchema, isActive: z.boolean() });

export async function updateSection(input: z.input<typeof sectionSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const data = parse(sectionSchema, input);
    const [current] = await db.select().from(sections).where(eq(sections.id, data.id));
    if (!current) throw new UserError("Section not found.");
    if (current.name === data.name && current.isActive === data.isActive) throw new UserError("Nothing changed.");

    await db.update(sections).set({ name: data.name, isActive: data.isActive }).where(eq(sections.id, data.id));
    if (!data.isActive) {
      // Sign out the section's shared account right away.
      const [account] = await db.select({ id: users.id }).from(users).where(eq(users.sectionId, data.id));
      if (account) await revokeUserSessions(account.id);
    }
    await audit({
      userId: session.userId,
      action: "SECTION_UPDATED",
      entityType: "section",
      entityId: data.id,
      oldValue: { name: current.name, isActive: current.isActive },
      newValue: { name: data.name, isActive: data.isActive },
    });
    updateTag(SECTIONS_TAG);
    refresh();
    return { ok: true, message: "Section updated." };
  });
}

/* ---------------------------------------------------------------- */
/* Accounts                                                          */
/* ---------------------------------------------------------------- */

const ownPasswordSchema = z
  .object({ current: z.string().min(1, "Enter your current password"), password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

/** Admin changes their own password; other admin sessions are signed out. */
export async function changeOwnPassword(input: z.input<typeof ownPasswordSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const data = parse(ownPasswordSchema, input);
    const [me] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, session.userId));
    if (!(await verifyPassword(data.current, me?.hash))) {
      throw new UserError("Current password is incorrect.", { current: "Incorrect password" });
    }
    if (data.current === data.password) throw new UserError("Choose a new password.", { password: "Same as current" });

    await db
      .update(users)
      .set({ passwordHash: await hashPassword(data.password), passwordChangedAt: new Date() })
      .where(eq(users.id, session.userId));
    await revokeUserSessions(session.userId, session.sessionId);
    await audit({ userId: session.userId, action: "PASSWORD_CHANGED", entityType: "user", entityId: session.userId });
    return { ok: true, message: "Password changed. Other sessions were signed out." };
  });
}

const resetSchema = z.intersection(z.object({ userId: uuidSchema }), newPassword);

/** Sets a new shared password for a section account and signs out all its devices. */
export async function resetAccountPassword(input: z.input<typeof resetSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const data = parse(resetSchema, input);
    const [account] = await db
      .update(users)
      .set({ passwordHash: await hashPassword(data.password), passwordChangedAt: new Date() })
      .where(and(eq(users.id, data.userId), eq(users.role, "STAFF")))
      .returning({ username: users.username });
    if (!account) throw new UserError("Account not found.");
    await revokeUserSessions(data.userId);
    await audit({
      userId: session.userId,
      action: "PASSWORD_RESET",
      entityType: "user",
      entityId: data.userId,
      newValue: { username: account.username },
    });
    refresh();
    return { ok: true, message: `Password for “${account.username}” updated. All its devices were signed out.` };
  });
}

const accountActiveSchema = z.object({ userId: uuidSchema, isActive: z.boolean() });

export async function setAccountActive(input: z.input<typeof accountActiveSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const data = parse(accountActiveSchema, input);
    const [account] = await db
      .update(users)
      .set({ isActive: data.isActive })
      .where(and(eq(users.id, data.userId), eq(users.role, "STAFF")))
      .returning({ username: users.username });
    if (!account) throw new UserError("Account not found.");
    if (!data.isActive) await revokeUserSessions(data.userId);
    await audit({
      userId: session.userId,
      action: data.isActive ? "ACCOUNT_ACTIVATED" : "ACCOUNT_DEACTIVATED",
      entityType: "user",
      entityId: data.userId,
      oldValue: { isActive: !data.isActive },
      newValue: { username: account.username, isActive: data.isActive },
    });
    refresh();
    return { ok: true, message: `“${account.username}” ${data.isActive ? "enabled" : "disabled"}.` };
  });
}
