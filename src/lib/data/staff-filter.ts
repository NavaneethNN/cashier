import "server-only";
import { inArray } from "drizzle-orm";
import { users } from "@/db/schema";
import { STAFF_ROLES } from "@/lib/roles";

/** Floor staff accounts only (TLs and associates): never the admin or a duty officer. */
export const isStaffAccount = () => inArray(users.role, [...STAFF_ROLES]);
