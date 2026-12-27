import { z } from "zod";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./auth/password-policy";
import { CATEGORY_NAME_MAX, PRODUCT_NAME_MAX, REASON_MAX, ROLE_NAME_MAX,
  SECTION_NAME_MAX, STAFF_NAME_MAX, UNIT_MAX } from "./constants";
import { isIsoDate } from "@kg/core/dates";

/** Collapses internal whitespace and trims. */
const cleanText = (max: number, label: string) =>
  z
    .string({ error: `${label} is required` })
    .transform((v) => v.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1, `${label} is required`).max(max, `${label} must be at most ${max} characters`));

export const staffNameSchema = cleanText(STAFF_NAME_MAX, "Staff name").pipe(
  z.string().regex(/^[\p{L}\p{M} .'-]+$/u, "Use letters, spaces, dots, hyphens or apostrophes only"),
);

export const productNameSchema = cleanText(PRODUCT_NAME_MAX, "Product name");
export const categoryNameSchema = cleanText(CATEGORY_NAME_MAX, "Category name");
/** Optional: an empty unit is stored as "" and simply not shown. */
export const unitSchema = z
  .string()
  .default("")
  .transform((v) => v.replace(/\s+/g, " ").trim())
  .pipe(z.string().max(UNIT_MAX, `Unit must be at most ${UNIT_MAX} characters`));
export const sectionNameSchema = cleanText(SECTION_NAME_MAX, "Section name");
export const reasonSchema = cleanText(REASON_MAX, "Reason");

export const passwordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(MAX_PASSWORD_LENGTH, `Password must be at most ${MAX_PASSWORD_LENGTH} characters`)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Password must contain letters and numbers");

/** Staff sign in with a 4-digit Staff ID and a 4-digit PIN (any 4 digits they like). */
export const staffIdSchema = z.string().trim().regex(/^\d{4}$/, "Staff ID must be 4 digits");
export const pinSchema = z
  .string()
  .regex(/^\d{4}$/, "PIN must be 4 digits");
/** A role, by its id (Admin → Roles). */
export const roleIdSchema = z.uuid("Choose a role");

export const roleNameSchema = z
  .string()
  .trim()
  .min(2, "Enter the role's name")
  .max(ROLE_NAME_MAX, `At most ${ROLE_NAME_MAX} characters`);

export const uuidSchema = z.uuid("Invalid id");
export const isoDateSchema = z.string().refine(isIsoDate, "Invalid date");

/** Maps a zod error to { field: firstMessage }. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    out[key] ??= issue.message;
  }
  return out;
}
