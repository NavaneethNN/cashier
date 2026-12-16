import type { Role } from "../db/schema";

/**
 * Who can do what. The admin and duty officers use the admin pages (duty officers can do
 * everything the admin can, except manage duty officers); TLs and associates are the
 * floor staff (roster, counts, cash). Duty officers sign in like staff, with a 4-digit
 * Staff ID and their own PIN; the admin with a username and password. Duty officers also
 * declare their own cash (Admin → My Cash), but are never on the roster and never count stock.
 */
export const ADMIN_ROLES = ["ADMIN", "DUTY_OFFICER"] as const;
export const STAFF_ROLES = ["TL", "ASSOCIATE"] as const;
/** Declare their own cash and card at the end of a shift: floor staff and duty officers (who bill in Vista too). */
export const CASH_ROLES = ["TL", "ASSOCIATE", "DUTY_OFFICER"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Uses the admin pages (the admin or a duty officer). */
export const isAdminRole = (role: Role): role is AdminRole => role === "ADMIN" || role === "DUTY_OFFICER";
/** Floor staff: on the roster, counts stock, declares cash. */
export const isStaffRole = (role: Role): role is StaffRole => role === "TL" || role === "ASSOCIATE";
/**
 * Declares their own cash and card (Cash & card). Duty officers do, with no stock counting and no
 * roster shift (their window is open all business day); the admin account never does.
 */
export const declaresCash = (role: Role) => role === "TL" || role === "ASSOCIATE" || role === "DUTY_OFFICER";
/** Signs in with a Staff ID and a PIN they choose (everyone but the admin). */
export const usesPin = (role: Role) => role !== "ADMIN";
/** May add, change, disable or reset the PIN of an account with this role. */
export const canManageRole = (manager: Role, role: Role) => isAdminRole(manager) && (isStaffRole(role) || (role === "DUTY_OFFICER" && manager === "ADMIN"));

export const ROLE_LABEL: Record<Role, string> = { ADMIN: "Admin", DUTY_OFFICER: "Duty officer", TL: "TL", ASSOCIATE: "Associate" };
