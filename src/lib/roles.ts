import type { Role } from "../db/schema";

/**
 * Who can do what. The admin and duty officers use the admin pages (duty officers can do
 * everything the admin can, except manage duty officers); TLs and associates are the
 * floor staff (roster, counts, cash). Duty officers sign in like staff, with a 4-digit
 * Staff ID and their own PIN; the admin with a username and password. Duty officers also
 * declare their own cash (Admin → My Cash), but are never on the roster and never count stock.
 * The store person (STORE) signs in like staff and sees only the store pages: the physical
 * opening of every section and shift, and the Stock Closing (view and edit; not lock or unlock).
 * They also manage the product categories (the Stock Closing Sheet's groups).
 * They are never on the roster, never count stock and never declare cash.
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
/** The store person: enters physical openings and works on the Stock Closing (the /store pages). */
export const isStoreRole = (role: Role) => role === "STORE";
/** May change the Stock Closing table and upload Vista reports: the admin, duty officers and the store person (lock and unlock stay with the admin pages). */
export const editsClosing = (role: Role) => isAdminRole(role) || role === "STORE";
/** May enter and correct physical openings: the admin, duty officers and the store person. */
export const entersOpenings = editsClosing;
/** May add, rename, reorder and delete product categories and put products in them: the admin, duty officers and the store person. */
export const editsCategories = editsClosing;
/**
 * Their PIN is set by the admin (or, for the store person, a duty officer), never claimed
 * by whoever types the Staff ID first: duty officers and the store person can change
 * closing figures, so an unset account must not be open to anyone who knows the ID.
 */
export const pinSetByAdmin = (role: Role) => role === "DUTY_OFFICER" || role === "STORE";
/** Signs in with a Staff ID and a PIN they choose (everyone but the admin). */
export const usesPin = (role: Role) => role !== "ADMIN";
/** May add, change, disable or reset the PIN of an account with this role. */
export const canManageRole = (manager: Role, role: Role) =>
  isAdminRole(manager) && (isStaffRole(role) || role === "STORE" || (role === "DUTY_OFFICER" && manager === "ADMIN"));

/** Names people see. An associate is called CRE; the stored role stays ASSOCIATE. */
export const ROLE_LABEL: Record<Role, string> = { ADMIN: "Admin", DUTY_OFFICER: "Duty officer", TL: "TL", ASSOCIATE: "CRE", STORE: "Store" };
