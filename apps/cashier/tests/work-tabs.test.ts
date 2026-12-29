import { test } from "node:test";
import assert from "node:assert/strict";
import { type Access, cleanAccess, type Permissions } from "../src/lib/permissions";
import { activeTab, hasWorkBar, isOrdersScreen, workTabs } from "../src/lib/work-tabs";

const role = (a: Partial<Access> & { permissions?: Permissions } = {}): Access =>
  cleanAccess({ isSuper: false, permissions: {}, onRoster: false, countsStock: false, declaresCash: false, teamLeader: false, locksStock: false, ...a });
const tabs = (a: Access, counting = ["lobby"], qrOn = true) => workTabs(a, { qrOn, counting });
const show = (a: Access, counting?: string[], qrOn?: boolean) => tabs(a, counting, qrOn).map((t) => `${t.label} ${t.href}`);

const all = role({ onRoster: true, countsStock: true, permissions: { qr_orders: "EDIT", closing: "EDIT" } });

test("a role with several jobs gets a tab for each", () => {
  assert.deepEqual(show(all), ["Home /staff", "Orders /staff/orders", "Count /staff/lobby", "Closing /admin/closing"]);
  assert.deepEqual(show(all, ["gold", "lobby"])[2], "Count /staff#count", "several sections: picked on My duties");
  assert.deepEqual(show(all, []), ["Home /staff", "Orders /staff/orders", "Closing /admin/closing"], "nothing to count today");
  assert.deepEqual(show(all, ["lobby"], false), ["Home /staff", "Count /staff/lobby", "Closing /admin/closing"], "QR ordering off");
  const more = role({ ...all, declaresCash: true, permissions: { ...all.permissions, opening: "EDIT" } });
  assert.deepEqual(show(more), ["Home /staff", "Orders /staff/orders", "Count /staff/lobby", "Cash /staff/cash", "Office /admin"]);
});

test("one job, or an office role: no tabs", () => {
  assert.deepEqual(show(role({ onRoster: true, countsStock: true })), []);
  assert.deepEqual(show(role({ onRoster: true, permissions: { qr_orders: "EDIT" } })), []);
  assert.deepEqual(show(role({ permissions: { qr_orders: "EDIT", closing: "EDIT" }, declaresCash: true })), []);
  assert.deepEqual(show(role({ isSuper: true })), []);
});

test("a role tied to sections, off the roster, moves between Orders and its office pages", () => {
  const lobby = (permissions: Permissions) => role({ permissions: { qr_orders: "EDIT", ...permissions }, orderSections: ["lobby"] });
  assert.deepEqual(show(lobby({})), []);
  assert.deepEqual(show(lobby({ closing: "READ" })), ["Home /admin", "Orders /staff/orders", "Closing /admin/closing"]);
  assert.deepEqual(show(lobby({ closing: "READ", products: "READ" })), ["Home /admin", "Orders /staff/orders"]);
});

test("the tab of the page shown is marked", () => {
  const at = (path: string) => activeTab(tabs(all), path);
  assert.deepEqual(["/staff", "/staff/orders", "/staff/lobby", "/staff/lobby/receipts", "/staff/practice", "/admin/closing", "/admin"].map(at), [
    "home",
    "orders",
    "count",
    "count",
    "count",
    "office",
    "office",
  ]);
  assert.equal(at("/staff/cash"), null, "no tab for it");
  assert.equal(activeTab(tabs(role({ permissions: { qr_orders: "EDIT", closing: "READ" }, orderSections: ["lobby"] })), "/admin"), "home");
  assert.deepEqual(["/login", "/", "/no-access", "/staff", "/admin/closing"].map(hasWorkBar), [false, false, false, true, true]);
  assert.deepEqual(["/staff/orders", "/admin/orders", "/staff", "/staff/ordersx"].map(isOrdersScreen), [true, true, false, false]);
});
