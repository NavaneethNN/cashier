import "server-only";
import { db, type Tx } from "@kg/db";
import { auditLogs, type DataTables } from "@kg/db/schema";
import { dataTables } from "./test-mode";

export const AUDIT_ACTIONS = [
  "LOGIN",
  "LOGOUT",
  "PRODUCT_CREATED",
  "PRODUCT_UPDATED",
  "PRODUCT_ACTIVATED",
  "PRODUCT_DEACTIVATED",
  "PRODUCT_ASSIGNED",
  "PRODUCT_UNASSIGNED",
  "CATEGORY_CREATED",
  "CATEGORY_RENAMED",
  "CATEGORY_DELETED",
  "CATEGORIES_REORDERED",
  "CATEGORY_PRODUCTS_REORDERED",
  "PRODUCT_CATEGORY_SET",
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
  "ROLE_CREATED",
  "ROLE_UPDATED",
  "ROLE_DELETED",
  "STAFF_CREATED",
  "STAFF_UPDATED",
  "STAFF_PERMISSIONS",
  "PIN_RESET",
  "PIN_CHANGED",
  "PIN_SET",
  "ALLOCATION_UPDATED",
  "SHIFTS_UPDATED",
  "CASH_SUBMITTED",
  "CASH_VISTA_SAVED",
  "CASH_VISTA_UPLOADED",
  "CASH_EDIT_REQUESTED",
  "CASH_EDIT_APPROVED",
  "CASH_LOCK_REQUESTED",
  "CASH_REQUEST_CANCELLED",
  "CASH_LOCKED",
  "CASH_LOCKED_BY_ADMIN",
  "CASH_LOCK_SETTING",
  "CHANGE_CASH_SETTING",
  "VOUCHER_PHOTO_SETTING",
  "CLOSING_COLUMNS_SETTING",
  "CASH_REOPENED",
  "CHANGE_CASH_SENT",
  "CHANGE_CASH_ACCEPTED",
  "CHANGE_CASH_REJECTED",
  "CHANGE_CASH_RETURNED",
  "CHANGE_CASH_CONFIRMED",
  "CHANGE_CASH_SENT_BACK",
  "CHANGE_CASH_PUT_BACK",
  "VOUCHER_VERIFIED",
  "VOUCHER_REJECTED",
  "VOUCHER_RESENT",
  "SHIFT_CREATED",
  "SHIFT_UPDATED",
  "SHIFT_ARCHIVED",
  "SHIFT_RESTORED",
  "SHIFT_DELETED",
  "TEST_MODE_ON",
  "TEST_MODE_OFF",
  "TEST_DATA_CLEARED",
  "CLOSING_ADJUSTED",
  "CLOSING_MOVED",
  "CLOSING_LOCKED",
  "CLOSING_UNLOCKED",
  "CLOSING_CARRY",
  "VISTA_UPLOADED",
  "SECTION_STAFF_UPDATED",
  "OPENING_SAVED",
  "OPENING_CLEARED",
  "OPERATION_MODE_SET",
  "SHIFT_PRODUCTS_SET",
  "EVENING_OPENED_EARLY",
  "EVENING_OPEN_UNDONE",
  "QR_SETTING",
  "QR_CATEGORY_CREATED",
  "QR_CATEGORY_RENAMED",
  "QR_CATEGORIES_REORDERED",
  "QR_CATEGORY_HIDDEN",
  "QR_CATEGORY_RESTORED",
  "QR_ITEM_CREATED",
  "QR_ITEM_UPDATED",
  "QR_ITEM_MADE_IN",
  "QR_ITEM_SOLD_OUT",
  "QR_ITEM_BACK_IN_STOCK",
  "QR_ITEM_ARCHIVED",
  "QR_ITEM_RESTORED",
  "QR_UPSELL_CREATED",
  "QR_UPSELL_UPDATED",
  "QR_UPSELL_PAUSED",
  "QR_UPSELL_RESUMED",
  "QR_UPSELL_DELETED",
  "QR_SPEND_TARGET_SET",
  "QR_SCREEN_CREATED",
  "QR_SCREEN_UPDATED",
  "QR_SCREEN_ARCHIVED",
  "QR_SCREEN_RESTORED",
  "QR_SCREEN_CODE_REPLACED",
  "QR_SHOW_ADDED",
  "QR_SHOW_UPDATED",
  "QR_SHOW_CANCELLED",
  "QR_SHOW_RESTORED",
  "QR_SHOW_DELETED",
  "QR_SHOWS_COPIED",
  "QR_OPTIONS_SET",
  "QR_ORDER_PLACED",
  "QR_ORDER_STATUS",
  "QR_ORDER_PAID",
  "QR_ORDER_PICKED_UP",
  "QR_ORDER_HANDED_OVER",
  "QR_ORDER_CANCELLED",
  // Written before refunds were given in cash only.
  "QR_ORDER_REFUNDED",
  "QR_PAYMENTS_SET",
  "QR_PAYMENT_KEYS_SAVED",
  "QR_PAYMENT_KEYS_REMOVED",
  "QR_ORDER_PAID_ONLINE",
  "QR_PAYMENT_REFUSED",
  "QR_PUSH_SUBSCRIBED",
  "QR_PAUSED",
  "QR_RESUMED",
  "QR_BATCH_STARTED",
  "QR_BATCH_STOPPED",
  "QR_EXTRA_PAYMENT_REFUNDED",
  "QR_REFUND_DUE",
  "QR_REFUND_GIVEN",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITIES = [
  "user",
  "role",
  "product",
  "product_category",
  "section",
  "section_products",
  "stock_entry",
  "stock_movement",
  "allocation",
  "shift",
  "work_shift",
  "cash_declaration",
  "closing_sheet",
  "physical_opening",
  "settings",
  "qr_category",
  "qr_menu_item",
  "qr_upsell",
  "qr_screen",
  "qr_show",
  "qr_order",
] as const;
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
export function auditStatement(events: AuditEvent | AuditEvent[], table: DataTables["auditLogs"] = auditLogs) {
  return db.insert(table).values((Array.isArray(events) ? events : [events]).map(toRow));
}

/** Writes audit rows, inside the caller's transaction when given one. */
export async function audit(events: AuditEvent | AuditEvent[], tx?: Tx, table: DataTables["auditLogs"] = auditLogs): Promise<void> {
  const rows = (Array.isArray(events) ? events : [events]).map(toRow);
  if (rows.length === 0) return;
  await (tx ?? db).insert(table).values(rows);
}

/*
 * Day-to-day data (counts, receipts, Vista, cash) is audited in the current
 * mode's log: test mode's entries go to the test log, like the data itself.
 * Setup changes (staff, products, roster, shifts, settings) always use the
 * real log (`audit` / `auditStatement`).
 */
export async function auditTable(): Promise<DataTables["auditLogs"]> {
  return (await dataTables()).auditLogs;
}

/** An (unexecuted) insert into the given log (see `auditTable`). Not async: a query returned from an async function would run. */
export function auditInto(table: DataTables["auditLogs"], events: AuditEvent | AuditEvent[]) {
  return auditStatement(events, table);
}

export async function dataAudit(events: AuditEvent | AuditEvent[], tx?: Tx): Promise<void> {
  await audit(events, tx, (await dataTables()).auditLogs);
}
