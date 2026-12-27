import "server-only";
import { sql } from "drizzle-orm";
import { roles, users } from "@kg/db/schema";

/** Accounts on the Duty Roster, by their role. */
export const isStaffAccount = () => sql`exists (select 1 from ${roles} where ${roles.id} = ${users.roleId} and ${roles.onRoster})`;

/** Accounts that declare their own cash, by their role. */
export const isCashAccount = () => sql`exists (select 1 from ${roles} where ${roles.id} = ${users.roleId} and ${roles.declaresCash})`;

/** TL for a team leader's role, else ASSOCIATE: the rank shown on the roster and used by duty sheets. */
export const staffRank = sql<"TL" | "ASSOCIATE">`case when exists (select 1 from ${roles} where ${roles.id} = ${users.roleId} and ${roles.teamLeader}) then 'TL' else 'ASSOCIATE' end`;
