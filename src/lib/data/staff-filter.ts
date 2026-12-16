import "server-only";
import { inArray } from "drizzle-orm";
import { users } from "@/db/schema";
import { CASH_ROLES, STAFF_ROLES } from "@/lib/roles";

/** Floor staff accounts only (TLs and associates): never the admin or a duty officer. */
export const isStaffAccount = () => inArray(users.role, [...STAFF_ROLES]);

/** Accounts that declare their own cash: floor staff and duty officers (never the admin). */
export const isCashAccount = () => inArray(users.role, [...CASH_ROLES]);
