import "server-only";
import { asc, desc, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { staffTeams, users } from "@/db/schema";

export type StaffAccount = {
  id: string;
  /** 4-digit staff ID used to sign in. */
  username: string;
  fullName: string;
  role: "TL" | "ASSOCIATE";
  isActive: boolean;
  passwordChangedAt: Date;
  /** Team section ids (Lobby and/or Gold). */
  teams: string[];
};

/** All TLs and associates (never includes PIN hashes). TLs first, then by name. */
export async function getStaffAccounts(): Promise<StaffAccount[]> {
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      role: users.role,
      isActive: users.isActive,
      passwordChangedAt: users.passwordChangedAt,
    })
    .from(users)
    .where(ne(users.role, "ADMIN"))
    .orderBy(desc(users.isActive), asc(users.role), asc(users.fullName));
  const teams = await db.select({ userId: staffTeams.userId, sectionId: staffTeams.sectionId }).from(staffTeams);
  return rows.map((r) => ({ ...r, teams: teams.filter((t) => t.userId === r.id).map((t) => t.sectionId) })) as StaffAccount[];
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
