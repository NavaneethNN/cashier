import "server-only";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

export type Account = {
  id: string;
  username: string;
  role: "ADMIN" | "STAFF";
  sectionId: string | null;
  isActive: boolean;
  passwordChangedAt: Date;
};

/** All login accounts (never includes password hashes). */
export async function getAccounts(): Promise<Account[]> {
  return db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      sectionId: users.sectionId,
      isActive: users.isActive,
      passwordChangedAt: users.passwordChangedAt,
    })
    .from(users)
    .orderBy(asc(users.role), asc(users.username));
}
