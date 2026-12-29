import "server-only";
import { sql } from "drizzle-orm";
import { roles, users } from "@kg/db/schema";

/** Accounts on the Duty Roster, by their role. */
export const isStaffAccount = () => sql`exists (select 1 from ${roles} where ${roles.id} = ${users.roleId} and ${roles.onRoster})`;

/** Whether someone declares their own cash: their own setting, else their role's. For queries that join `roles`; as `cleanAccess` works it out. */
export const declaresCash = sql<boolean>`coalesce((${users.accessChanges}->>'declaresCash')::boolean, ${roles.declaresCash})`;

/** Accounts that declare their own cash, by their role or their own permissions. */
export const isCashAccount = () => sql`exists (select 1 from ${roles} where ${roles.id} = ${users.roleId} and ${declaresCash})`;

/** TL for a team leader (by their role or their own permissions), else ASSOCIATE: the rank shown on the roster and used by duty sheets. */
export const staffRank = sql<
  "TL" | "ASSOCIATE"
>`case when exists (select 1 from ${roles} where ${roles.id} = ${users.roleId} and ${roles.onRoster} and coalesce((${users.accessChanges}->>'teamLeader')::boolean, ${roles.teamLeader})) then 'TL' else 'ASSOCIATE' end`;
