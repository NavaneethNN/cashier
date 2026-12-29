import { test } from "node:test";
import assert from "node:assert/strict";
import { auditRules } from "../src/lib/audit-areas";
import { type Access, cleanAccess, type Permissions } from "../src/lib/permissions";

const role = (permissions: Permissions, more: Partial<Access> = {}): Access =>
  cleanAccess({ isSuper: false, permissions, onRoster: false, countsStock: false, declaresCash: false, teamLeader: false, locksStock: false, ...more });
const seen = (a: Access) => [...new Set(auditRules(a).map((r) => r.entity))];

test("Audit Logs alone shows no entries: each needs the page it was made on", () => {
  assert.deepEqual(auditRules(role({ audit: "READ" })), []);
  assert.deepEqual(seen(role({ audit: "READ", products: "READ" })), ["product", "section_products", "product_category"]);
  assert.deepEqual(seen(role({ audit: "READ", cash: "READ" })), ["cash_declaration"]);
});

test("roles and payment settings are for super admins", () => {
  const superRules = auditRules(role({}, { isSuper: true }));
  assert.ok(superRules.some((r) => r.entity === "role"));
  assert.ok(superRules.some((r) => r.entity === "settings" && r.ids?.includes("qr_payment_settings")));
  const settings = auditRules(role({ audit: "READ", settings: "EDIT" })).filter((r) => r.entity === "settings");
  assert.ok(settings.every((r) => !r.ids?.includes("qr_payment_settings")));
  assert.ok(superRules.some((r) => r.entity === "settings" && r.action === "QR_PAYMENTS_SET"));
  assert.ok(
    settings.every((r) => r.ids !== undefined || r.notAction === "QR_PAYMENTS_SET"),
    "turning online payment on or off is not shown",
  );
  assert.ok(settings.some((r) => r.notIds?.includes("qr_payment_settings") && r.notIds.includes("test_mode")));
});

test("who works in a section every day is the roster's business, not the Sections page's", () => {
  assert.deepEqual(
    auditRules(role({ sections: "READ" })).map((r) => r.notAction),
    ["SECTION_STAFF_UPDATED"],
  );
  assert.ok(auditRules(role({ roster: "READ" })).some((r) => r.action === "SECTION_STAFF_UPDATED"));
});

test("QR order entries are for the office, not for floor staff with Orders", () => {
  assert.deepEqual(seen(role({ qr_orders: "READ" })), ["qr_order"]);
  assert.deepEqual(auditRules(role({ qr_orders: "EDIT", audit: "READ" }, { onRoster: true })), []);
});

test("one person's own permissions are for super admins", () => {
  assert.ok(auditRules(role({ audit: "READ", staff: "EDIT" })).some((r) => r.entity === "user" && r.notAction === "STAFF_PERMISSIONS"));
  assert.ok(!auditRules(role({ audit: "READ", staff: "EDIT" })).some((r) => r.action === "STAFF_PERMISSIONS"));
  assert.ok(auditRules(role({}, { isSuper: true })).some((r) => r.action === "STAFF_PERMISSIONS"));
});
