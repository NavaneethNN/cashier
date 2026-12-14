import type { Role } from "../db/schema";

/**
 * Who can do what. The admin and duty officers use the admin pages (duty officers can do
 * everything the admin can, except manage duty officers); TLs and associates are the
 * floor staff (roster, counts, cash). Duty officers sign in like staff, with a 4-digit
 * Staff ID and their own PIN; the admin with a username and password.
 */
export const ADMIN_ROLES = ["ADMIN", "DUTY_OFFICER"] as const;
export const STAFF_ROLES = ["TL", "ASSOCIATE"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Uses the admin pages (the admin or a duty officer). */
export const isAdminRole = (role: Role): role is AdminRole => role === "ADMIN" || role === "DUTY_OFFICER";
/** Floor staff: on the roster, counts stock, declares cash. */
export const isStaffRole = (role: Role): role is StaffRole => role === "TL" || role === "ASSOCIATE";
/** Signs in with a Staff ID and a PIN they choose (everyone but the admin). */
export const usesPin = (role: Role) => role !== "ADMIN";
/** May add, change, disable or reset the PIN of an account with this role. */
export const canManageRole = (manager: Role, role: Role) => isAdminRole(manager) && (isStaffRole(role) || (role === "DUTY_OFFICER" && manager === "ADMIN"));

export const ROLE_LABEL: Record<Role, string> = { ADMIN: "Admin", DUTY_OFFICER: "Duty officer", TL: "TL", ASSOCIATE: "Associate" };
