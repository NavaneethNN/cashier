import "server-only";
import { db, type Tx } from "@/db";
import { auditLogs } from "@/db/schema";

export const AUDIT_ACTIONS = [
  "LOGIN",
  "LOGOUT",
  "PRODUCT_CREATED",
  "PRODUCT_UPDATED",
  "PRODUCT_ACTIVATED",
  "PRODUCT_DEACTIVATED",
  "PRODUCT_ASSIGNED",
  "PRODUCT_UNASSIGNED",
  "PRODUCTS_REORDERED",
  "OPENING_SUBMITTED",
  "CLOSING_SUBMITTED",
  "STOCK_CORRECTED",
  "STOCK_EDITED",
  "STOCK_CLOSED",
  "STOCK_REOPENED",
  "RECEIPTS_SAVED",
  "COUNT_ORDER_CHANGED",
  "SECTION_UPDATED",
  "PASSWORD_CHANGED",
  "PASSWORD_RESET",
  "ACCOUNT_ACTIVATED",
  "ACCOUNT_DEACTIVATED",
  "STAFF_CREATED",
  "STAFF_UPDATED",
  "PIN_RESET",
  "PIN_CHANGED",
  "ALLOCATION_UPDATED",
  "SHIFTS_UPDATED",
  "CASH_SUBMITTED",
  "CASH_VISTA_SAVED",
  "CASH_EDIT_REQUESTED",
  "CASH_EDIT_APPROVED",
  "CASH_LOCK_REQUESTED",
  "CASH_REQUEST_CANCELLED",
  "CASH_LOCKED",
  "CASH_REOPENED",
  "SHIFT_CREATED",
  "SHIFT_UPDATED",
  "SHIFT_ARCHIVED",
  "SHIFT_RESTORED",
  "SHIFT_DELETED",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITIES = ["user", "product", "section", "section_products", "stock_entry", "stock_movement", "allocation", "shift", "work_shift", "cash_declaration"] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

export type AuditEvent = {
  userId: string | null;
  action: AuditAction;
  entityType: AuditEntity;
  entityId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
};

const toRow = (e: AuditEvent) => ({
  userId: e.userId,
  action: e.action,
  entityType: e.entityType,
  entityId: e.entityId ?? null,
  oldValue: e.oldValue ?? null,
  newValue: e.newValue ?? null,
});

/** An (unexecuted) insert of audit rows, for use inside `atomic([...])`. */
export function auditStatement(events: AuditEvent | AuditEvent[]) {
  return db.insert(auditLogs).values((Array.isArray(events) ? events : [events]).map(toRow));
}

/** Writes audit rows, inside the caller's transaction when given one. */
export async function audit(events: AuditEvent | AuditEvent[], tx?: Tx): Promise<void> {
  const rows = (Array.isArray(events) ? events : [events]).map(toRow);
  if (rows.length === 0) return;
  await (tx ?? db).insert(auditLogs).values(rows);
}
