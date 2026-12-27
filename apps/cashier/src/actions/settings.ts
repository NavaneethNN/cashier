"use server";

import { eq } from "drizzle-orm";
import { refresh, updateTag } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@kg/db";
import { sections, users } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditStatement } from "@kg/core/audit";
import { assertPermission, assertSession } from "@/lib/auth/dal";
import { checkCurrentSecret } from "@/lib/auth/current-secret";
import { hashPassword } from "@/lib/auth/password";
import { revokeSessionsStatement } from "@/lib/auth/session";
import { SECTIONS_TAG } from "@/lib/data/sections";
import { fieldErrorsOf, passwordSchema, sectionNameSchema, uuidSchema } from "@/lib/validation";

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(result.error));
  return result.data;
}

/* ---------------------------------------------------------------- */
/* Sections                                                          */
/* ---------------------------------------------------------------- */

const sectionSchema = z.object({ id: uuidSchema, name: sectionNameSchema, isActive: z.boolean(), countsStock: z.boolean(), declaresCash: z.boolean() });

export async function updateSection(input: z.input<typeof sectionSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("sections");
    const data = parse(sectionSchema, input);
    const [current] = await db.select().from(sections).where(eq(sections.id, data.id));
    if (!current) throw new UserError("Section not found.");
    const before = { name: current.name, isActive: current.isActive, countsStock: current.countsStock, declaresCash: current.declaresCash };
    const after = { name: data.name, isActive: data.isActive, countsStock: data.countsStock, declaresCash: data.declaresCash };
    if (JSON.stringify(before) === JSON.stringify(after)) throw new UserError("Nothing changed.");

    await atomic([
      db.update(sections).set(after).where(eq(sections.id, data.id)),
      auditStatement({ userId: session.userId, action: "SECTION_UPDATED", entityType: "section", entityId: data.id, oldValue: before, newValue: after }),
    ]);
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

/** The username-and-password account changes its own password; its other sessions are signed out. (Everyone else has a PIN.) */
export async function changeOwnPassword(input: z.input<typeof ownPasswordSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSession();
    if (!session.passwordLogin) throw new UserError("You sign in with a PIN: use Change PIN.");
    const data = parse(ownPasswordSchema, input);
    const [me] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, session.userId));
    await checkCurrentSecret(session.userId, data.current, me?.hash, "password");
    if (data.current === data.password) throw new UserError("Choose a new password.", { password: "Same as current" });

    await atomic([
      db
        .update(users)
        .set({ passwordHash: await hashPassword(data.password), passwordChangedAt: new Date() })
        .where(eq(users.id, session.userId)),
      revokeSessionsStatement(session.userId, session.sessionId),
      auditStatement({ userId: session.userId, action: "PASSWORD_CHANGED", entityType: "user", entityId: session.userId }),
    ]);
    return { ok: true, message: "Password changed. Other sessions were signed out." };
  });
}
