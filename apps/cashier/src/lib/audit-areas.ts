import type { AuditEntity } from "@kg/core/audit";
import { EVENING_OVERRIDE_KEY, EVENING_OVERRIDE_TEST_KEY } from "@/lib/evening-gate";
import { SHIFT_PRODUCTS_KEY } from "@/lib/operation-mode";
import { type Access, type Area, can, seesAllOrders } from "@/lib/permissions";

/**
 * Whose business each audit entry is (pure). Audit Logs opens the log, but an entry holds the
 * same details as the page it was made on, so it is shown only to someone who can open that page.
 */
export type AuditRule = {
  entity: AuditEntity;
  /** Only entries about these records (settings are kept by key). */
  ids?: readonly string[];
  /** Every entry of the entity but those about these records. */
  notIds?: readonly string[];
  /** Only this action, or every action but it. */
  action?: string;
  notAction?: string;
};

const SECTION_STAFF = "SECTION_STAFF_UPDATED";
const PERSON_PERMISSIONS = "STAFF_PERMISSIONS";
const PAYMENT_SETTINGS = ["qr_payment_settings"];
/** Online payment on or off: kept with the QR ordering options, but done on the Payments page. */
const PAYMENT_SWITCH = "QR_PAYMENTS_SET";
const OPENING_SETTINGS = [SHIFT_PRODUCTS_KEY];
const TEST_MODE_SETTINGS = ["test_mode"];
/** Opening the evening closing early is a stock closing matter, done in Settings. */
const EVENING_SETTINGS = [EVENING_OVERRIDE_KEY, EVENING_OVERRIDE_TEST_KEY];

const RULES: readonly (AuditRule & { seen: Area | ((access: Access) => boolean) })[] = [
  { entity: "user", notAction: PERSON_PERMISSIONS, seen: "staff" },
  // Only super admins set one person's permissions, and open Roles and Payments.
  { entity: "user", action: PERSON_PERMISSIONS, seen: (a) => a.isSuper },
  { entity: "role", seen: (a) => a.isSuper },
  { entity: "settings", ids: PAYMENT_SETTINGS, seen: (a) => a.isSuper },
  { entity: "settings", action: PAYMENT_SWITCH, seen: (a) => a.isSuper },
  { entity: "product", seen: "products" },
  { entity: "section_products", seen: "products" },
  { entity: "product_category", seen: (a) => can(a, "products") || can(a, "closing") },
  { entity: "section", notAction: SECTION_STAFF, seen: "sections" },
  { entity: "section", action: SECTION_STAFF, seen: "roster" },
  { entity: "allocation", seen: "roster" },
  { entity: "shift", seen: "roster" },
  { entity: "work_shift", seen: "shifts" },
  { entity: "stock_entry", seen: "closing" },
  { entity: "stock_movement", seen: "closing" },
  { entity: "closing_sheet", seen: "closing" },
  { entity: "physical_opening", seen: "opening" },
  { entity: "cash_declaration", seen: "cash" },
  { entity: "settings", ids: OPENING_SETTINGS, seen: "opening" },
  { entity: "settings", ids: TEST_MODE_SETTINGS, seen: "test_mode" },
  { entity: "settings", ids: EVENING_SETTINGS, seen: (a) => can(a, "settings") || can(a, "closing") },
  {
    entity: "settings",
    notIds: [...PAYMENT_SETTINGS, ...OPENING_SETTINGS, ...TEST_MODE_SETTINGS, ...EVENING_SETTINGS],
    notAction: PAYMENT_SWITCH,
    seen: "settings",
  },
  { entity: "qr_category", seen: "qr_menu" },
  { entity: "qr_menu_item", seen: "qr_menu" },
  { entity: "qr_upsell", seen: "qr_upsell" },
  { entity: "settings", action: "QR_SPEND_TARGET_SET", seen: "qr_upsell" },
  { entity: "qr_screen", seen: "qr_screens" },
  { entity: "qr_show", seen: "qr_screens" },
  { entity: "qr_order", seen: seesAllOrders },
];

/** The entries someone may see in Audit Logs. */
export const auditRules = (access: Access): AuditRule[] =>
  RULES.filter(({ seen }) => (typeof seen === "function" ? seen(access) : can(access, seen))).map((r) => ({
    entity: r.entity,
    ids: r.ids,
    notIds: r.notIds,
    action: r.action,
    notAction: r.notAction,
  }));

export const AUDIT_ENTITY_LABEL: Record<AuditEntity, string> = {
  user: "Accounts and sign-ins",
  role: "Roles",
  product: "Products",
  product_category: "Product categories",
  section: "Sections",
  section_products: "Section products",
  stock_entry: "Stock counts",
  stock_movement: "Receipt & Rejection",
  allocation: "Duty allocation",
  shift: "Duty roster",
  work_shift: "Shifts",
  cash_declaration: "Cash & card",
  closing_sheet: "Stock closing",
  physical_opening: "Physical opening",
  settings: "Settings and test mode",
  qr_category: "QR menu categories",
  qr_menu_item: "QR menu items",
  qr_upsell: "Upsell rules",
  qr_screen: "Screens",
  qr_show: "Shows",
  qr_order: "QR orders",
};
