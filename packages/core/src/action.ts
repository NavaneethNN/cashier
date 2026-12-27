import "server-only";
import { unstable_rethrow } from "next/navigation";

export type FieldErrors = Record<string, string>;

export type ActionResult<T = void> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string; fieldErrors?: FieldErrors };

/** An expected, user-facing failure (validation, business rule). */
export class UserError extends Error {
  constructor(
    message: string,
    readonly fieldErrors?: FieldErrors,
  ) {
    super(message);
    this.name = "UserError";
  }
}

/** Signed out, or the role does not allow it: for server actions and route handlers. */
export class AuthorizationError extends Error {
  constructor(message = "Your role does not allow this. Ask a super admin if you need it.") {
    super(message);
    this.name = "AuthorizationError";
  }
}

const PG_MESSAGES: Record<string, string> = {
  "23505": "That record already exists.",
  "23503": "A related record is missing or still in use.",
  "23514": "A value breaks a data rule (e.g. closing above available stock).",
  KGL01: "This cash record is locked (or waiting for the staff member's OK) and can no longer be changed.",
};

/** Friendly messages for specific constraints, which are the source of truth for these rules. */
const CONSTRAINT_MESSAGES: Record<string, UserError> = {
  roles_name_unique: new UserError("A role with this name already exists.", { name: "Name already in use" }),
  users_role_id_roles_id_fk: new UserError("That role was deleted, or someone was just given it. Reload the page and try again."),
  users_username_unique: new UserError("A Staff ID was taken a moment ago. Reload the page and try again.", {}),
  products_name_unique: new UserError("A product with this name already exists.", { productName: "Name already in use" }),
  product_categories_name_unique: new UserError("A category with this name already exists.", { name: "Name already in use" }),
  products_category_id_product_categories_id_fk: new UserError("This category still has products, or was just deleted. Reload the page and try again."),
  stock_entries_section_date_shift_unique: new UserError("This shift's stock was just submitted from another device. Reload the page."),
  cash_declarations_user_date_unique: new UserError("Today's cash is already submitted. Reload the page."),
  work_shifts_name_unique: new UserError("A shift with this name already exists.", { name: "Name already in use" }),
  cash_requests_one_pending: new UserError("A request is already waiting for this person. Reload the page."),
  stock_entry_items_closing_le_available: new UserError(
    "A closing quantity is higher than the available stock. Reload the page and check the values.",
  ),
};

function pgError(error: unknown): { code?: string; constraint?: string } {
  for (let e: unknown = error, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const { code, constraint } = e as { code?: unknown; constraint?: unknown };
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) {
      return { code, constraint: typeof constraint === "string" ? constraint : undefined };
    }
  }
  return {};
}

/**
 * Wraps a server action body: expected errors become `{ ok: false }`,
 * framework control flow (redirect/notFound) is rethrown, and anything
 * unexpected is logged server-side without leaking details to the browser.
 */
export async function runAction<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof UserError) return { ok: false, error: error.message, fieldErrors: error.fieldErrors };
    if (error instanceof AuthorizationError) return { ok: false, error: error.message };
    const { code, constraint } = pgError(error);
    const known = constraint ? CONSTRAINT_MESSAGES[constraint] : undefined;
    if (known) return { ok: false, error: known.message, fieldErrors: known.fieldErrors };
    if (code && PG_MESSAGES[code]) return { ok: false, error: PG_MESSAGES[code] };
    console.error("[action] unexpected error", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/** FormData / unknown → trimmed string. */
export function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
