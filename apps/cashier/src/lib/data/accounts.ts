import "server-only";
import { asc, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "@kg/db";
import { roles, users } from "@kg/db/schema";
import { accessColumns } from "@/lib/auth/dal";
import { type Access, changesFrom, cleanAccess, countChanges } from "@/lib/permissions";

export type StaffAccount = {
  id: string;
  /** 4-digit staff ID used to sign in. */
  username: string;
  fullName: string;
  roleId: string;
  roleName: string;
  access: Access;
  /** The role's access, without the person's own changes. */
  roleAccess: Access;
  /** How many of their permissions differ from the role's. */
  changes: number;
  /** Changes whenever the account or its role is edited, so permissions set over an older version are refused. */
  accessVersion: string;
  isActive: boolean;
  /** They have a PIN (false: new or reset; they choose one at their next sign-in, or an admin sets it). */
  hasPin: boolean;
  passwordChangedAt: Date;
};

export const accessVersion = (userAt: Date, roleAt: Date) => `${userAt.toISOString()}|${roleAt.toISOString()}`;

/** Every account but the username-and-password one (never includes PIN hashes): office roles, then team leaders, then other staff, by role and name. */
export async function getStaffAccounts(): Promise<StaffAccount[]> {
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      roleId: roles.id,
      roleName: roles.name,
      access: accessColumns,
      isActive: users.isActive,
      hasPin: sql<boolean>`${users.passwordHash} IS NOT NULL`,
      passwordChangedAt: users.passwordChangedAt,
      userAt: users.updatedAt,
      roleAt: roles.updatedAt,
    })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(ne(users.role, "ADMIN"))
    .orderBy(desc(users.isActive), desc(roles.isSuper), asc(roles.onRoster), desc(roles.teamLeader), asc(sql`lower(${roles.name})`), asc(users.fullName));
  return rows.map(({ userAt, roleAt, ...r }) => {
    const access = cleanAccess(r.access);
    const roleAccess = cleanAccess({ ...r.access, changes: null });
    return { ...r, access, roleAccess, changes: countChanges(changesFrom(roleAccess, access)), accessVersion: accessVersion(userAt, roleAt) };
  });
}

/** The admin's own password timestamp (for the settings page). */
export async function getAdminPasswordChangedAt(userId: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: users.passwordChangedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.at ?? null;
}
