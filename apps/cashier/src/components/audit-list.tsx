import { Badge } from "@kg/ui/badge";
import type { AuditRow } from "@/lib/data/audit";
import { formatRupees } from "@kg/core/cash";
import { formatDateTime } from "@kg/core/dates";
import { AREAS, LEGACY_ROLE_LABEL } from "@/lib/permissions";

/** Roles are kept by name; older entries hold the fixed roles there were before. */
const roleLabel = (role: unknown) => LEGACY_ROLE_LABEL[String(role)] ?? String(role ?? "");

type RoleValue = Record<string, unknown> & { permissions?: Record<string, string> };
const SWITCHES = {
  onRoster: "on the roster",
  countsStock: "counts stock",
  declaresCash: "declares cash",
  teamLeader: "team leader",
  locksStock: "locks stock closing",
  cancelsOrders: "cancels QR orders",
};
const levelName = (level: string | undefined) => (level === "EDIT" ? "Edit" : level === "READ" ? "Read only" : "No access");

/** The sections making a QR item; none picked is all of them. */
const madeIn = (names: unknown) => (Array.isArray(names) && names.length ? names.join(", ") : "Every section");

/** One product, or the list of a change made to several at once. */
const productNames = (v: { product?: string; products?: string[] }) => v.product ?? (v.products ?? []).join(", ");

/** What changed in a role: "Staff: Read only → Edit · counts stock on". */
function roleChanges(o: RoleValue, n: RoleValue): string {
  const parts = AREAS.filter((a) => o.permissions?.[a.key] !== n.permissions?.[a.key]).map(
    (a) => `${a.label}: ${levelName(o.permissions?.[a.key])} → ${levelName(n.permissions?.[a.key])}`,
  );
  for (const [key, label] of Object.entries(SWITCHES)) if (Boolean(o[key]) !== Boolean(n[key])) parts.push(`${label} ${n[key] ? "on" : "off"}`);
  const orders = (v: RoleValue) => (Array.isArray(v.orderSections) ? v.orderSections.join(", ") : "not tied to a section");
  if (orders(o) !== orders(n)) parts.push(`QR orders: ${orders(o)} → ${orders(n)}`);
  return parts.join(" · ");
}

const LABELS: Record<string, string> = {
  QR_SETTING: "QR ordering switched",
  QR_CATEGORY_CREATED: "QR category added",
  QR_CATEGORY_RENAMED: "QR category renamed",
  QR_CATEGORIES_REORDERED: "QR categories reordered",
  QR_CATEGORY_HIDDEN: "QR category hidden",
  QR_CATEGORY_RESTORED: "QR category shown again",
  QR_ITEM_CREATED: "QR menu item added",
  QR_ITEM_UPDATED: "QR menu item edited",
  QR_ITEM_MADE_IN: "Where a QR item is made",
  QR_ITEM_SOLD_OUT: "QR item sold out",
  QR_ITEM_BACK_IN_STOCK: "QR item available again",
  QR_ITEM_ARCHIVED: "QR item archived",
  QR_ITEM_RESTORED: "QR item restored",
  QR_UPSELL_CREATED: "Upsell rule added",
  QR_UPSELL_UPDATED: "Upsell rule edited",
  QR_UPSELL_PAUSED: "Upsell rule paused",
  QR_UPSELL_RESUMED: "Upsell rule turned back on",
  QR_UPSELL_DELETED: "Upsell rule deleted",
  QR_SPEND_TARGET_SET: "Spend target turned on or off",
  QR_SCREEN_CREATED: "Screen added",
  QR_SCREEN_UPDATED: "Screen edited",
  QR_SCREEN_ARCHIVED: "Screen archived",
  QR_SCREEN_RESTORED: "Screen restored",
  QR_SCREEN_CODE_REPLACED: "Screen QR code replaced",
  QR_SHOW_ADDED: "Show added",
  QR_SHOW_UPDATED: "Show edited",
  QR_SHOW_CANCELLED: "Show cancelled",
  QR_SHOW_RESTORED: "Show back on",
  QR_SHOW_DELETED: "Show deleted",
  QR_SHOWS_COPIED: "Shows copied from previous day",
  QR_OPTIONS_SET: "QR ordering options changed",
  QR_ORDER_PLACED: "QR order placed by a guest",
  QR_ORDER_STATUS: "QR order moved on",
  QR_ORDER_PAID: "QR order paid at the counter",
  QR_ORDER_PICKED_UP: "QR order picked up from another section",
  QR_ORDER_HANDED_OVER: "QR order delivered",
  QR_ORDER_CANCELLED: "QR order cancelled",
  QR_ORDER_REFUNDED: "QR online payment refunded",
  QR_PAYMENTS_SET: "QR payment settings changed",
  QR_PAYMENT_KEYS_SAVED: "Razorpay keys saved",
  QR_PAYMENT_KEYS_REMOVED: "Razorpay keys removed",
  QR_ORDER_PAID_ONLINE: "QR order paid online",
  QR_PAYMENT_REFUSED: "Fake or wrong QR payment refused",
  QR_PUSH_SUBSCRIBED: "QR order alerts turned on",
  QR_PAUSED: "QR ordering paused",
  QR_RESUMED: "QR ordering resumed",
  QR_BATCH_STARTED: "Interval Mode or timer mode turned on",
  QR_BATCH_STOPPED: "Interval Mode or timer mode turned off",
  QR_EXTRA_PAYMENT_REFUNDED: "Second QR payment refunded",
  QR_REFUND_DUE: "Cash to give back to a guest",
  QR_REFUND_GIVEN: "Cash given back to a guest",
  LOGIN: "Signed in",
  LOGOUT: "Signed out",
  PRODUCT_CREATED: "Product created",
  PRODUCT_UPDATED: "Product edited",
  PRODUCT_ACTIVATED: "Product activated",
  PRODUCT_DEACTIVATED: "Product deactivated",
  PRODUCT_ASSIGNED: "Product assigned",
  PRODUCT_UNASSIGNED: "Product removed from section",
  CATEGORY_CREATED: "Category added",
  CATEGORY_RENAMED: "Category renamed",
  CATEGORY_DELETED: "Category deleted",
  CATEGORIES_REORDERED: "Categories reordered",
  CATEGORY_PRODUCTS_REORDERED: "Category products reordered",
  PRODUCT_CATEGORY_SET: "Product category changed",
  PRODUCTS_REORDERED: "Products reordered",
  OPENING_SUBMITTED: "Opening submitted",
  CLOSING_SUBMITTED: "Closing submitted",
  STOCK_CORRECTED: "Stock corrected",
  STOCK_EDITED: "Edited by staff",
  STOCK_CLOSED: "Stock closed",
  STOCK_REOPENED: "Stock reopened",
  COUNT_ORDER_CHANGED: "Counting order changed",
  SECTION_UPDATED: "Section updated",
  SECTION_STAFF_UPDATED: "Every-day staff changed",
  PASSWORD_CHANGED: "Password changed",
  PASSWORD_RESET: "Password reset",
  ACCOUNT_ACTIVATED: "Account enabled",
  ACCOUNT_DEACTIVATED: "Account disabled",
  STAFF_CREATED: "Staff added",
  STAFF_UPDATED: "Staff edited",
  STAFF_PERMISSIONS: "Own permissions changed",
  PIN_RESET: "PIN reset",
  PIN_CHANGED: "PIN changed",
  PIN_SET: "PIN chosen by the person",
  ALLOCATION_UPDATED: "Duty allocation",
  SHIFTS_UPDATED: "Duty roster",
  RECEIPTS_SAVED: "Receipt & Rejection",
  CASH_SUBMITTED: "Cash submitted",
  CASH_VISTA_SAVED: "Vista figures entered",
  CASH_VISTA_UPLOADED: "Vista shift summary uploaded",
  CASH_EDIT_REQUESTED: "Cash correction sent",
  CASH_EDIT_APPROVED: "Cash correction approved",
  CASH_LOCK_REQUESTED: "Cash lock sent",
  CASH_REQUEST_CANCELLED: "Cash request withdrawn",
  CASH_LOCKED: "Cash locked",
  CASH_LOCKED_BY_ADMIN: "Cash locked by admin",
  CASH_LOCK_SETTING: "Cash lock setting",
  CHANGE_CASH_SETTING: "Change cash setting",
  VOUCHER_PHOTO_SETTING: "Voucher photo setting",
  CLOSING_COLUMNS_SETTING: "Closing sheet columns",
  CASH_REOPENED: "Cash reopened",
  CHANGE_CASH_SENT: "Change cash handed over",
  CHANGE_CASH_ACCEPTED: "Change cash accepted",
  CHANGE_CASH_REJECTED: "Change cash rejected",
  CHANGE_CASH_RETURNED: "Change cash returned",
  CHANGE_CASH_CONFIRMED: "Change cash closed",
  CHANGE_CASH_SENT_BACK: "Change cash sent back",
  CHANGE_CASH_PUT_BACK: "Change cash put back",
  VOUCHER_VERIFIED: "Voucher verified",
  VOUCHER_REJECTED: "Voucher rejected",
  VOUCHER_RESENT: "Voucher photo sent again",
  SHIFT_CREATED: "Shift added",
  SHIFT_UPDATED: "Shift edited",
  SHIFT_ARCHIVED: "Shift archived",
  SHIFT_RESTORED: "Shift restored",
  SHIFT_DELETED: "Shift deleted",
  TEST_MODE_ON: "Test mode on",
  TEST_MODE_OFF: "Test mode off",
  TEST_DATA_CLEARED: "Test data deleted",
  CLOSING_ADJUSTED: "Closing value adjusted",
  CLOSING_MOVED: "Closing moved to another shift",
  CLOSING_LOCKED: "Closing locked",
  CLOSING_UNLOCKED: "Closing unlocked",
  CLOSING_CARRY: "Previous shift difference",
  VISTA_UPLOADED: "Vista report uploaded",
  OPENING_SAVED: "Physical opening saved",
  OPENING_CLEARED: "Physical opening cleared",
  OPERATION_MODE_SET: "Stock operation mode",
  SHIFT_PRODUCTS_SET: "Shift products (Operation 2)",
  EVENING_OPENED_EARLY: "Evening closing opened early",
  EVENING_OPEN_UNDONE: "Early evening opening undone",
  ROLE_CREATED: "Role created",
  ROLE_UPDATED: "Role changed",
  ROLE_DELETED: "Role deleted",
};

const rupees = (paise: unknown) => (typeof paise === "number" ? formatRupees(paise) : "—");
const qty = (v: unknown) => (v === null ? "blank" : typeof v === "number" ? v.toLocaleString("en-IN", { maximumFractionDigits: 3 }) : String(v ?? "—"));
const day = (iso: unknown) =>
  String(iso ?? "")
    .split("-")
    .reverse()
    .join("-");

export function auditLabel(action: string): string {
  return LABELS[action] ?? action;
}

const sectionSwitch = (before: unknown, after: unknown, label: string) =>
  typeof after === "boolean" && before !== after ? ` · ${label} ${after ? "on" : "off"}` : "";

type Json = Record<string, unknown> | null;

/** A one-line human summary of an audit event. */
function summarize(row: AuditRow): string {
  const n = (row.newValue ?? {}) as Json & Record<string, unknown>;
  const o = (row.oldValue ?? {}) as Json & Record<string, unknown>;
  switch (row.action) {
    case "PRODUCT_CREATED":
      return withUnit(n);
    case "PRODUCT_UPDATED":
      return `${withUnit(o)} → ${withUnit(n)}`;
    case "PRODUCT_ACTIVATED":
    case "PRODUCT_DEACTIVATED":
      return String(n.product ?? "");
    case "PRODUCT_ASSIGNED":
      return `${productNames(n)} → ${n.section}${n.position && n.position !== "end" ? ` (position ${n.position})` : ""}`;
    case "PRODUCT_UNASSIGNED":
      return `${productNames(o)} removed from ${o.section}`;
    case "CATEGORY_CREATED":
    case "CATEGORY_DELETED":
      return String(n.name ?? o.name ?? "");
    case "CATEGORY_RENAMED":
      return `${o.name} → ${n.name}`;
    case "CATEGORIES_REORDERED":
      return ((n.order as string[] | undefined) ?? []).join(", ");
    case "CATEGORY_PRODUCTS_REORDERED":
      return `${n.category}: ${(n.order as string[] | undefined)?.slice(0, 5).join(", ")}${((n.order as string[]) ?? []).length > 5 ? "…" : ""}`;
    case "PRODUCT_CATEGORY_SET":
      return `${n.product}: ${o.category ?? "No category"} → ${n.category ?? "No category"}`;
    case "PRODUCTS_REORDERED":
      return `${n.section}: ${(n.order as string[] | undefined)?.slice(0, 5).join(", ")}${((n.order as string[]) ?? []).length > 5 ? "…" : ""}`;
    case "OPENING_SUBMITTED":
    case "CLOSING_SUBMITTED":
      return `${n.section} · by ${n.staffName} · ${(n.items as unknown[] | undefined)?.length ?? 0} products`;
    case "STOCK_CORRECTED":
      return `${n.section} · ${(n.items as unknown[] | undefined)?.length ?? 0} item(s) changed · “${n.reason}”`;
    case "STOCK_EDITED":
      return `${n.section} · by ${n.staffName} · ${(n.items as unknown[] | undefined)?.length ?? 0} item(s) changed`;
    case "STOCK_CLOSED":
    case "STOCK_REOPENED":
      return `${n.section} · ${String(n.businessDate ?? "")
        .split("-")
        .reverse()
        .join("-")}`;
    case "COUNT_ORDER_CHANGED":
      return `${n.section} · ${n.reset ? "reset to admin order" : "custom order set by staff"}`;
    case "SECTION_UPDATED":
      return `${o.name} → ${n.name}${o.isActive !== n.isActive ? (n.isActive ? " (activated)" : " (deactivated)") : ""}${sectionSwitch(o.countsStock, n.countsStock, "counts stock")}${sectionSwitch(o.declaresCash, n.declaresCash, "declares cash")}`;
    case "ROLE_CREATED":
      return [n.name, roleChanges({}, n)].filter(Boolean).join(" · ");
    case "ROLE_UPDATED":
      return [o.name === n.name ? n.name : `${o.name} → ${n.name}`, roleChanges(o, n)].filter(Boolean).join(" · ");
    case "ROLE_DELETED":
      return String(o.name ?? "");
    case "PASSWORD_RESET":
    case "ACCOUNT_ACTIVATED":
    case "ACCOUNT_DEACTIVATED":
    case "PIN_RESET":
      return [n.fullName, n.username && `(${n.username})`].filter(Boolean).join(" ");
    case "STAFF_CREATED":
      return `${n.fullName} (${n.username}) · ${roleLabel(n.role)}`;
    case "STAFF_UPDATED":
      return `${o.fullName} (${roleLabel(o.role)}) → ${n.fullName} (${roleLabel(n.role)})`;
    case "STAFF_PERMISSIONS":
      return [`${n.fullName} (${roleLabel(n.role)})`, roleChanges(o, n), n.followsRole && "follows the role again"].filter(Boolean).join(" · ");
    case "ALLOCATION_UPDATED":
    case "SHIFTS_UPDATED":
      return [
        `For ${String(n.businessDate ?? "")
          .split("-")
          .reverse()
          .join("-")}`,
        n.sheet,
      ]
        .filter(Boolean)
        .join(" · ");
    case "RECEIPTS_SAVED":
      return `${n.section} · ${day(n.businessDate)} · ${(n.changes as unknown[] | undefined)?.length ?? 0} product(s)`;
    case "CASH_SUBMITTED":
      return `${n.staff} · ${day(n.businessDate)} · cash ${rupees(n.cash)}, card ${rupees(n.card)}${n.voucher ? ` · incl. ${rupees(n.voucher)} vouchers` : ""}`;
    case "CASH_VISTA_SAVED":
      return `${n.staff} · ${day(n.businessDate)} · Vista cash ${rupees(o.vistaCash)} → ${rupees(n.vistaCash)}, card ${rupees(o.vistaCard)} → ${rupees(n.vistaCard)}${n.source ? ` · from ${n.source}` : ""}`;
    case "CASH_VISTA_UPLOADED":
      return `${day(n.businessDate)} · ${n.file} · ${n.filled} filled${(n.noStaff as unknown[] | undefined)?.length ? ` · no Staff ID for ${(n.noStaff as string[]).join(", ")}` : ""}`;
    case "CASH_EDIT_REQUESTED":
    case "CASH_EDIT_APPROVED":
      return `${n.staff} · ${day(n.businessDate)} · cash ${rupees(o.cash)} → ${rupees(n.cash)}, card ${rupees(o.card)} → ${rupees(n.card)}`;
    case "CASH_LOCK_REQUESTED":
    case "CASH_LOCKED":
      return `${n.staff} · ${day(n.businessDate)} · ${n.summary}`;
    case "CASH_LOCKED_BY_ADMIN":
      return `${n.staff} · ${day(n.businessDate)} · ${n.summary} · without staff OK, staff told`;
    case "CASH_LOCK_SETTING":
      return `Staff OK before locking: ${n.enabled ? "on" : "off"}`;
    case "CHANGE_CASH_SETTING":
      return `Change cash: ${n.enabled ? "on" : "off"}`;
    case "VOUCHER_PHOTO_SETTING":
      return `Voucher photo: ${n.enabled ? "on" : "off"}`;
    case "CLOSING_COLUMNS_SETTING":
      return `${n.column}: ${n.shown ? "shown" : "hidden"}`;
    case "CASH_REOPENED":
      return `${n.staff} · ${day(n.businessDate)} · open for ${n.for}`;
    case "CHANGE_CASH_SENT":
    case "CHANGE_CASH_ACCEPTED":
    case "CHANGE_CASH_REJECTED":
    case "CHANGE_CASH_RETURNED":
    case "CHANGE_CASH_CONFIRMED":
    case "CHANGE_CASH_SENT_BACK":
      return [`${n.staff} → ${n.to}`, day(n.businessDate), rupees(n.amount), n.note ? `“${n.note}”` : "", n.after ?? ""].filter(Boolean).join(" · ");
    case "CHANGE_CASH_PUT_BACK":
      return `${n.staff} · ${day(n.businessDate)} · ${rupees(o.change)} put back in their notes`;
    case "VOUCHER_VERIFIED":
      return `${n.staff} · ${day(n.businessDate)} · ${rupees(n.amount)}`;
    case "VOUCHER_REJECTED":
      return `${n.staff} · ${day(n.businessDate)} · ${rupees(n.amount)} · “${n.note}” · cash ${rupees(o.cash)} → ${rupees(n.cash)}`;
    case "VOUCHER_RESENT":
      return `${n.staff} · ${day(n.businessDate)} · ${rupees(n.amount)} · cash ${rupees(o.cash)} → ${rupees(n.cash)}`;
    case "SHIFT_CREATED":
    case "SHIFT_ARCHIVED":
    case "SHIFT_RESTORED":
      return `${n.name} · ${n.hours}`;
    case "SHIFT_DELETED":
      return `${o.name} · ${o.hours}`;
    case "SHIFT_UPDATED":
      return o.summary === n.summary ? `${n.name}` : `${o.summary} → ${n.summary}`;
    case "SECTION_STAFF_UPDATED": {
      const list = (v: unknown) => (Array.isArray(v) && v.length ? v.join(", ") : "");
      const changes = [list(n.added) && `added ${list(n.added)}`, list(n.removed) && `removed ${list(n.removed)}`].filter(Boolean);
      return `${n.section} · ${changes.join(" · ") || "no change"}`;
    }
    case "CLOSING_CARRY":
      return `${n.sheet} · ${n.period} · ${day(n.businessDate)} · ${n.carry ? "taken off the variance" : "not taken off"}`;
    case "QR_ITEM_MADE_IN":
      return `${n.name}: ${madeIn(o.sections)} → ${madeIn(n.sections)}`;
    case "QR_PAYMENT_REFUSED":
      return `${[n.why, n.paymentId].filter(Boolean).join(" · ")} · no order was made`;
    case "QR_REFUND_DUE":
      return `${rupees(n.amountPaise)} · ${n.why ?? ""}`;
    case "QR_REFUND_GIVEN":
      return `${rupees(n.amountPaise)}${n.note ? ` · “${n.note}”` : ""}`;
    case "TEST_DATA_CLEARED":
      return `${o.rows ?? 0} test record(s) deleted`;
    case "CLOSING_ADJUSTED": {
      // Physical closing (older rows only have this), or the staff Receipt / Rejection.
      const field = "receipt" in n ? "receipt" : "rejection" in n ? "rejection" : "physical";
      const what = field === "physical" ? "" : ` ${field} (staff)`;
      return `${n.sheet} · ${n.period} · ${day(n.businessDate)} · ${n.product}${what}: ${qty(o[field])} → ${qty(n[field])}`;
    }
    case "CLOSING_LOCKED":
      return `${n.sheet} · ${n.period} · ${day(n.businessDate)} · ${n.short ?? 0} short, ${n.excess ?? 0} excess, ${n.adjusted ?? 0} adjusted`;
    case "CLOSING_UNLOCKED":
      return `${n.sheet} · ${n.period} · ${day(n.businessDate)}`;
    case "VISTA_UPLOADED":
      return `${n.sheet} · ${n.period} · ${day(n.businessDate)} · ${n.fileName}`;
    case "OPENING_SAVED":
      return `${n.section} · ${n.shift} · ${day(n.businessDate)} · ${n.products ?? 0} product(s)${n.changed ? `, ${n.changed} changed` : ""}`;
    case "OPENING_CLEARED":
      return `${n.section} · ${n.shift} · ${day(n.businessDate)} · back to the carried-forward figures`;
    case "OPERATION_MODE_SET":
      return String(n.label ?? n.mode ?? "");
    case "SHIFT_PRODUCTS_SET":
      return `From ${day(n.from)} · ${n.common ?? 0} common, ${n.separate ?? 0} separate${
        Array.isArray(n.nowCommon) && n.nowCommon.length ? ` · now common: ${n.nowCommon.join(", ")}` : ""
      }${Array.isArray(n.nowSeparate) && n.nowSeparate.length ? ` · now separate: ${n.nowSeparate.join(", ")}` : ""}`;
    case "EVENING_OPENED_EARLY":
      return `${day(n.businessDate)}${Array.isArray(n.pending) && n.pending.length ? ` · morning closing pending: ${n.pending.join(", ")}` : ""}`;
    case "EVENING_OPEN_UNDONE":
      return `${day(o.businessDate)} · opened by ${o.byName ?? "—"}`;
    case "CASH_REQUEST_CANCELLED":
      return `${n.staff} · ${day(n.businessDate)} · ${n.kind === "EDIT" ? "correction" : "lock"} request withdrawn`;
    default:
      return "";
  }
}

export function AuditList({ rows, empty = "No entries." }: { rows: AuditRow[]; empty?: string }) {
  if (rows.length === 0) {
    return <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <ol className="divide-y rounded-2xl border bg-card">
      {rows.map((row) => {
        const hasDetail = row.oldValue !== null || row.newValue !== null;
        return (
          <li key={row.id} className="px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-xs text-muted-foreground tabular-nums">{formatDateTime(row.createdAt)}</span>
              <Badge variant={row.action === "STOCK_CORRECTED" ? "destructive" : "secondary"}>{auditLabel(row.action)}</Badge>
              <span className="text-xs text-muted-foreground">
                by <span className="text-foreground">{row.username ?? "system"}</span>
              </span>
            </div>
            {summarize(row) && <p className="mt-1 break-words">{summarize(row)}</p>}
            {hasDetail && (
              <details className="mt-1.5 text-xs">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Details</summary>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  {row.oldValue !== null && (
                    <pre className="overflow-x-auto rounded-lg bg-muted/50 p-2">
                      <span className="text-muted-foreground">Before</span>
                      {"\n"}
                      {JSON.stringify(row.oldValue, null, 2)}
                    </pre>
                  )}
                  {row.newValue !== null && (
                    <pre className="overflow-x-auto rounded-lg bg-muted/50 p-2">
                      <span className="text-muted-foreground">After</span>
                      {"\n"}
                      {JSON.stringify(row.newValue, null, 2)}
                    </pre>
                  )}
                </div>
              </details>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function withUnit(v: Record<string, unknown>): string {
  return v.unit ? `${v.productName} (${v.unit})` : String(v.productName);
}
