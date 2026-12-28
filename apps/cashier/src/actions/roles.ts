"use server";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db, withTransaction } from "@kg/db";
import { roles, sections, users } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { audit } from "@kg/core/audit";
import { assertSuper } from "@/lib/auth/dal";
import { type Access, cleanAccess, storedPermissions } from "@/lib/permissions";
import { fieldErrorsOf, roleNameSchema, uuidSchema } from "@/lib/validation";

const roleSchema = z.object({
  name: roleNameSchema,
  permissions: z.record(z.string(), z.enum(["READ", "EDIT"])),
  onRoster: z.boolean(),
  countsStock: z.boolean(),
  declaresCash: z.boolean(),
  teamLeader: z.boolean(),
  locksStock: z.boolean(),
  cancelsOrders: z.boolean().optional(),
  orderSections: z.array(uuidSchema).max(30).optional(),
});
const saveSchema = roleSchema.extend({
  /** Absent for a new role. */
  id: uuidSchema.optional(),
  /** The version the edit was made on. */
  base: z.string().optional(),
});

/** What the audit log keeps of a role. */
const auditValue = (name: string, a: Access, sectionNames: ReadonlyMap<string, string>) => ({
  name,
  permissions: a.permissions,
  onRoster: a.onRoster,
  countsStock: a.countsStock,
  declaresCash: a.declaresCash,
  teamLeader: a.teamLeader,
  locksStock: a.locksStock,
  // Only when on, so roles saved before QR ordering keep their audit shape.
  ...(a.cancelsOrders && { cancelsOrders: true }),
  ...(a.orderSections.length > 0 && { orderSections: a.orderSections.map((id) => sectionNames.get(id) ?? "a deleted section") }),
});

const loadSectionNames = async () => new Map((await db.select({ id: sections.id, name: sections.name }).from(sections)).map((s) => [s.id, s.name]));

const FIXED = "The Super admin role always has full access. It cannot be changed or deleted.";

/** Creates a role, or saves changes to one. Changes apply to everyone with the role at their next tap. Super admins only. */
export async function saveRole(input: z.input<typeof saveSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const parsed = saveSchema.safeParse(input);
    if (!parsed.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(parsed.error));
    const { id, base, name, ...rest } = parsed.data;
    const access = cleanAccess({ ...rest, orderSections: rest.orderSections ?? [], isSuper: false });
    const names = await loadSectionNames();
    if (access.orderSections.some((id) => !names.has(id))) throw new UserError("A section you picked no longer exists. Reload the page.");
    const values = {
      name,
      permissions: storedPermissions(access),
      onRoster: access.onRoster,
      countsStock: access.countsStock,
      declaresCash: access.declaresCash,
      teamLeader: access.teamLeader,
      locksStock: access.locksStock,
      cancelsOrders: access.cancelsOrders,
    };
    const people = await withTransaction(async (tx) => {
      if (!id) {
        const newId = randomUUID();
        await tx.insert(roles).values({ id: newId, ...values });
        await audit({ userId: session.userId, action: "ROLE_CREATED", entityType: "role", entityId: newId, newValue: auditValue(name, access, names) }, tx);
        return 0;
      }
      const [current] = await tx.select().from(roles).where(eq(roles.id, id)).for("update");
      if (!current) throw new UserError("This role was deleted. Reload the page.");
      if (current.isSuper) throw new UserError(FIXED);
      if (base !== current.updatedAt.toISOString()) throw new UserError("This role was changed by someone else. Reload the page and try again.");
      const before = auditValue(current.name, cleanAccess(current), names);
      await tx.update(roles).set({ ...values, updatedAt: new Date() }).where(eq(roles.id, id));
      await audit({ userId: session.userId, action: "ROLE_UPDATED", entityType: "role", entityId: id, oldValue: before, newValue: auditValue(name, access, names) }, tx);
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.roleId, id), eq(users.isActive, true)));
      return n;
    });
    refresh();
    return {
      ok: true,
      message: !id ? `${name} created. Give it to people in Staff.` : people > 0 ? `${name} saved. It applies to ${people} ${people === 1 ? "person" : "people"} now.` : `${name} saved.`,
    };
  });
}

/** Deletes a role nobody has. Super admins only. */
export async function deleteRole(input: { id: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertSuper();
    const id = uuidSchema.safeParse(input?.id);
    if (!id.success) throw new UserError("Invalid role.");
    const names = await loadSectionNames();
    const name = await withTransaction(async (tx) => {
      const [current] = await tx.select().from(roles).where(eq(roles.id, id.data)).for("update");
      if (!current) throw new UserError("This role is already deleted. Reload the page.");
      if (current.isSuper) throw new UserError(FIXED);
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(users).where(eq(users.roleId, current.id));
      if (n > 0) throw new UserError(`${n} ${n === 1 ? "person has" : "people have"} this role (disabled accounts count). Give them another role first.`);
      await tx.delete(roles).where(eq(roles.id, current.id));
      await audit({ userId: session.userId, action: "ROLE_DELETED", entityType: "role", entityId: current.id, oldValue: auditValue(current.name, cleanAccess(current), names) }, tx);
      return current.name;
    });
    refresh();
    return { ok: true, message: `${name} deleted.` };
  });
}
