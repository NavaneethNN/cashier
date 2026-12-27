import "server-only";
import { asc, desc, eq, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@kg/db";
import { roles, users } from "@kg/db/schema";
import { type Access, cleanAccess } from "@/lib/permissions";

export type RoleView = {
  id: string;
  name: string;
  access: Access;
  /** Accounts with this role (disabled ones included). */
  people: number;
  /** Changes whenever the role is edited, so an edit made over an older version is refused. */
  version: string;
};

/** Every role: Super admin first, then by name. */
export const getRoles = cache(async (): Promise<RoleView[]> => {
  const rows = await db
    .select({ role: roles, people: sql<number>`count(${users.id})::int` })
    .from(roles)
    .leftJoin(users, eq(users.roleId, roles.id))
    .groupBy(roles.id)
    .orderBy(desc(roles.isSuper), asc(sql`lower(${roles.name})`));
  return rows.map(({ role, people }) => ({ id: role.id, name: role.name, access: cleanAccess(role), people, version: role.updatedAt.toISOString() }));
});
