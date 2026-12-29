import { test } from "node:test";
import assert from "node:assert/strict";
import { rowScopeFor } from "../src/lib/allocation";
import {
  changesFrom,
  cleanChanges,
  countChanges,
  type Access,
  AREAS,
  can,
  canAllocate,
  canCancelOrders,
  canLockStock,
  canManageRole,
  canSetCashRules,
  cleanAccess,
  cleanPermissions,
  hasOffice,
  homePath,
  menuAreas,
  openAreas,
  type Permissions,
  pinSetByAdmin,
  seesAllOrders,
  storedPermissions,
} from "../src/lib/permissions";

const role = (a: Partial<Access> & { permissions?: Permissions } = {}): Access =>
  cleanAccess({ isSuper: false, permissions: {}, onRoster: false, countsStock: false, declaresCash: false, teamLeader: false, locksStock: false, ...a });

// The starting roles, as migration 0029 makes them.
const everything = Object.fromEntries(AREAS.map((a) => [a.key, "EDIT"])) as Permissions;
const superAdmin = role({ isSuper: true });
const officer = role({ permissions: everything, declaresCash: true, locksStock: true });
const tl = role({ onRoster: true, countsStock: true, declaresCash: true, teamLeader: true });
const cre = role({ onRoster: true, countsStock: true, declaresCash: true });
const store = role({ permissions: { closing: "EDIT", opening: "EDIT" } });

test("levels: no access, read only and edit", () => {
  const r = role({ permissions: { products: "READ", cash: "EDIT" } });
  assert.deepEqual([can(r, "products"), can(r, "products", "EDIT")], [true, false]);
  assert.deepEqual([can(r, "cash"), can(r, "cash", "EDIT")], [true, true], "edit includes read");
  assert.deepEqual([can(r, "staff"), can(r, "staff", "EDIT")], [false, false]);
  assert.deepEqual(
    openAreas(r).map((a) => a.key),
    ["products", "cash"],
  );
});

test("the Super admin has everything, whatever is stored", () => {
  for (const a of AREAS) assert.equal(can(superAdmin, a.key, "EDIT"), true, a.key);
  assert.equal(canLockStock(superAdmin), true);
  assert.equal(homePath(superAdmin), "/admin");
});

test("stored permissions are cleaned: unknown areas and levels dropped, view-only areas never Edit", () => {
  assert.deepEqual(cleanPermissions({ products: "EDIT", nonsense: "EDIT", staff: "ADMIN", audit: "EDIT", activity: "READ" }), {
    products: "EDIT",
    audit: "READ",
    activity: "READ",
  });
  for (const bad of [null, "x", ["products"], 3]) assert.deepEqual(cleanPermissions(bad), {});
});

test("switches that need another are off without it", () => {
  const offRoster = role({ countsStock: true, teamLeader: true, declaresCash: true });
  assert.deepEqual([offRoster.countsStock, offRoster.teamLeader, offRoster.declaresCash], [false, false, true]);
  assert.equal(canLockStock(role({ permissions: { closing: "READ" }, locksStock: true })), false, "read only never locks");
  assert.equal(canLockStock(role({ permissions: { closing: "EDIT" } })), false, "edit alone does not lock");
  assert.equal(canLockStock(role({ permissions: { closing: "EDIT" }, locksStock: true })), true);
});

test("where each role lands after signing in", () => {
  assert.equal(homePath(officer), "/admin");
  assert.equal(homePath(store), "/admin");
  assert.equal(homePath(cre), "/staff");
  assert.equal(homePath(role({ onRoster: true, permissions: { products: "READ" } })), "/staff", "someone with both starts on their duties");
  assert.equal(homePath(role({ declaresCash: true })), "/admin/my-cash");
  assert.equal(homePath(role()), "/no-access");
});

test("the starting roles keep what they had", () => {
  assert.equal(hasOffice(tl), false);
  assert.equal(canLockStock(officer), true);
  assert.equal(canLockStock(store), false);
  assert.equal(store.declaresCash, false);
  assert.deepEqual(
    openAreas(store).map((a) => a.key),
    ["closing", "opening"],
  );
  assert.deepEqual([canAllocate(officer), canAllocate(tl), canAllocate(cre), canAllocate(store)], [true, true, false, false]);
  assert.equal(rowScopeFor(officer, undefined), "ALL");
});

test("PINs: set by an admin for roles that open an office area, declare cash or change QR orders", () => {
  assert.deepEqual([officer, store, superAdmin, role({ onRoster: true, permissions: { products: "READ" } })].map(pinSetByAdmin), [true, true, true, true]);
  assert.deepEqual([tl, cre, role({ declaresCash: true }), role({ onRoster: true, permissions: { qr_orders: "EDIT" } })].map(pinSetByAdmin), [
    true,
    true,
    true,
    true,
  ]);
  assert.deepEqual(
    [role({ onRoster: true, countsStock: true }), role({ onRoster: true, permissions: { qr_orders: "READ" } })].map(pinSetByAdmin),
    [false, false],
    "only counting, or only looking at orders",
  );
});

test("who manages whom: Staff edit never reaches roles that edit staff; a super admin manages anyone", () => {
  assert.equal(canManageRole(officer, cre), true);
  assert.equal(canManageRole(officer, store), true);
  assert.equal(canManageRole(officer, officer), false);
  assert.equal(canManageRole(officer, superAdmin), false);
  assert.equal(canManageRole(superAdmin, superAdmin), true);
  assert.equal(canManageRole(role({ permissions: { staff: "READ" } }), cre), false);
  assert.equal(canManageRole(tl, cre), false);
});

test("Staff edit gives only roles that open nothing more than the manager's own", () => {
  const hr = role({ permissions: { staff: "EDIT", roster: "READ" } });
  assert.equal(canManageRole(hr, cre), true, "floor roles open no office area");
  assert.equal(canManageRole(hr, role({ declaresCash: true })), true, "declaring own cash is not office access");
  assert.equal(canManageRole(hr, role({ permissions: { roster: "READ" } })), true, "the same level");
  assert.equal(canManageRole(hr, role({ permissions: { roster: "EDIT" } })), false, "a higher level");
  assert.equal(canManageRole(hr, role({ permissions: { cash: "READ" } })), false, "an area the manager lacks");
  assert.equal(canManageRole(hr, store), false, "the Store role edits closing and openings");
  const closer = role({ permissions: { staff: "EDIT", closing: "EDIT" } });
  assert.equal(canManageRole(closer, role({ permissions: { closing: "EDIT" } })), true);
  assert.equal(canManageRole(closer, role({ permissions: { closing: "EDIT" }, locksStock: true })), false, "locking needs a manager who locks");
  assert.equal(canManageRole(officer, role({ permissions: { closing: "EDIT" }, locksStock: true })), true);
});

test("QR orders: any role can view or change them, and floor roles stay floor roles", () => {
  const viewer = role({ ...cre, permissions: { qr_orders: "READ" } });
  const worker = role({ ...cre, permissions: { qr_orders: "EDIT" } });
  assert.deepEqual(
    [can(cre, "qr_orders"), can(viewer, "qr_orders"), can(viewer, "qr_orders", "EDIT"), can(worker, "qr_orders", "EDIT")],
    [false, true, false, true],
  );
  for (const r of [viewer, worker]) {
    assert.deepEqual([hasOffice(r), homePath(r), seesAllOrders(r)], [false, "/staff", false]);
    assert.equal(canManageRole(role({ permissions: { staff: "EDIT" } }), r), false, "a manager without Orders can't hand them out");
    assert.equal(canManageRole(role({ permissions: { staff: "EDIT", qr_orders: "EDIT" } }), r), true);
  }
  const office = role({ permissions: { qr_orders: "READ" } });
  assert.deepEqual([hasOffice(office), homePath(office), seesAllOrders(office)], [true, "/admin", true]);
  assert.equal(canManageRole(role({ permissions: { staff: "EDIT" } }), office), false);
  assert.equal(
    seesAllOrders(role({ onRoster: true, permissions: { qr_orders: "EDIT", products: "READ" } })),
    false,
    "on the roster: only the section they are in",
  );
  assert.deepEqual([seesAllOrders(superAdmin), seesAllOrders(store)], [true, false]);
});

test("a role tied to sections gets only their orders", () => {
  const lobby = role({ permissions: { qr_orders: "EDIT" }, orderSections: ["lobby", "lobby"] });
  assert.deepEqual(lobby.orderSections, ["lobby"]);
  assert.deepEqual([seesAllOrders(lobby), homePath(lobby), pinSetByAdmin(lobby)], [false, "/staff/orders", true]);
  assert.deepEqual(
    menuAreas(lobby, true).map((a) => a.href),
    ["/staff/orders"],
  );
  assert.equal(homePath(role({ permissions: { qr_orders: "EDIT", products: "READ" }, orderSections: ["lobby"] })), "/admin");
  assert.equal(homePath(role({ ...cre, permissions: { qr_orders: "EDIT" }, orderSections: ["lobby"] })), "/staff");
  // Stored with the permissions, and read back from there; meaningless without Orders.
  const stored = storedPermissions(lobby);
  assert.deepEqual(stored, { qr_orders: "EDIT", qr_order_sections: ["lobby"] });
  assert.deepEqual(cleanAccess({ ...lobby, orderSections: undefined, permissions: stored }), lobby);
  assert.deepEqual(role({ permissions: { products: "READ" }, orderSections: ["lobby"] }).orderSections, []);
  // A manager tied to the Lobby can't hand out other sections' orders.
  const manager = role({ permissions: { staff: "EDIT", qr_orders: "EDIT" }, orderSections: ["lobby"] });
  const office = role({ permissions: { qr_orders: "EDIT" } });
  const gold = role({ permissions: { qr_orders: "EDIT" }, orderSections: ["gold"] });
  assert.deepEqual(
    [lobby, gold, office].map((r) => canManageRole(manager, r)),
    [true, false, false],
  );
  assert.equal(canManageRole(role({ permissions: { staff: "EDIT", qr_orders: "EDIT" } }), gold), true);
});

test("cash settings need Edit on both Settings and Cash & Card", () => {
  assert.deepEqual([superAdmin, officer].map(canSetCashRules), [true, true]);
  assert.equal(canSetCashRules(role({ permissions: { settings: "EDIT", cash: "READ" } })), false);
  assert.equal(canSetCashRules(role({ permissions: { settings: "READ", cash: "EDIT" } })), false);
});

test("cancelling QR orders is its own switch and needs Edit on Orders", () => {
  assert.equal(canCancelOrders(superAdmin), true);
  assert.equal(canCancelOrders(role({ permissions: { qr_orders: "EDIT" } })), false);
  assert.equal(canCancelOrders(role({ permissions: { qr_orders: "READ" }, cancelsOrders: true })), false);
  const canceller = role({ ...cre, permissions: { qr_orders: "EDIT" }, cancelsOrders: true });
  assert.equal(canCancelOrders(canceller), true);
  assert.equal(canManageRole(role({ permissions: { staff: "EDIT", qr_orders: "EDIT" } }), canceller), false, "needs a manager who cancels");
});

test("one person's own permissions: raised or lowered, the rest follows the role", () => {
  const person = (r: Access, changes: unknown) => cleanAccess({ ...r, changes });
  const changes = { permissions: { qr_orders: "EDIT", closing: "READ" }, orderSections: ["lobby"] };
  const arun = person(cre, changes);
  assert.deepEqual(
    [can(arun, "qr_orders", "EDIT"), can(arun, "closing"), can(arun, "closing", "EDIT"), arun.orderSections, arun.countsStock],
    [true, true, false, ["lobby"], true],
  );
  // The role is edited later: what wasn't changed for them follows, what was stays.
  const later = person(role({ ...cre, declaresCash: false, permissions: { products: "READ", qr_orders: "READ" } }), changes);
  assert.deepEqual([later.declaresCash, can(later, "products"), can(later, "qr_orders", "EDIT")], [false, true, true]);
  // Taken away, though the role has it.
  const less = person(officer, { permissions: { cash: "NONE" }, locksStock: false });
  assert.deepEqual([can(officer, "cash"), can(less, "cash"), canLockStock(officer), canLockStock(less)], [true, false, true, false]);
  assert.deepEqual(person(cre, null), cre);
  assert.deepEqual(person(superAdmin, { permissions: { cash: "NONE" } }), superAdmin, "a super admin always has everything");
});

test("a person's switches still need what they depend on", () => {
  assert.equal(cleanAccess({ ...store, changes: { countsStock: true, teamLeader: true } }).countsStock, false, "not on the roster");
  assert.equal(cleanAccess({ ...cre, changes: { locksStock: true, cancelsOrders: true } }).locksStock, false, "needs Edit on Stock Closing");
  assert.equal(cleanAccess({ ...cre, changes: { permissions: { closing: "EDIT" }, locksStock: true } }).locksStock, true);
});

test("only real differences from the role are kept", () => {
  assert.equal(changesFrom(cre, cre), null);
  const wanted = role({ ...cre, countsStock: false, permissions: { qr_orders: "EDIT", audit: "READ" }, orderSections: ["lobby"] });
  const kept = changesFrom(cre, wanted);
  assert.deepEqual(kept, { permissions: { qr_orders: "EDIT", audit: "READ" }, orderSections: ["lobby"], countsStock: false });
  assert.equal(countChanges(kept), 4);
  assert.deepEqual(cleanAccess({ ...cre, changes: JSON.parse(JSON.stringify(kept)) }), wanted, "stored and read back");
  const lower = role({ ...officer, permissions: { ...officer.permissions, closing: "READ" } });
  assert.deepEqual(changesFrom(officer, lower), { permissions: { closing: "READ" } }, "locking goes with Edit: not a change of its own");
  const tied = role({ ...cre, permissions: { qr_orders: "EDIT" }, orderSections: ["gold"] });
  assert.deepEqual(changesFrom(tied, { ...tied, orderSections: [] }), { orderSections: [] }, "untied from the role's section");
  assert.deepEqual(cleanAccess({ ...cre, permissions: storedPermissions(tied), orderSections: undefined, changes: { orderSections: [] } }).orderSections, []);
});

test("damaged stored changes are ignored", () => {
  for (const bad of [null, "x", [], {}, { permissions: { nope: "EDIT", cash: "ALL" }, isSuper: true, onRoster: true, declaresCash: "yes" }])
    assert.equal(cleanChanges(bad), null);
  assert.deepEqual(cleanChanges({ permissions: { audit: "EDIT" } }), { permissions: { audit: "READ" } }, "a view-only page");
});

test("a staff manager gives only the QR orders they see themselves", () => {
  const manager = (more: Partial<Access>) => role({ permissions: { staff: "EDIT", qr_orders: "EDIT" }, ...more });
  const orders = (more: Partial<Access>) => role({ permissions: { qr_orders: "EDIT" }, ...more });
  const office = manager({});
  const floor = manager({ onRoster: true });
  const lobby = manager({ orderSections: ["lobby"] });
  for (const target of [orders({}), orders({ onRoster: true }), orders({ orderSections: ["gold"] })])
    assert.equal(canManageRole(office, target), true, "the office sees every section");
  assert.equal(canManageRole(lobby, orders({ orderSections: ["lobby"] })), true);
  assert.equal(canManageRole(lobby, orders({ orderSections: ["lobby", "gold"] })), false);
  assert.equal(canManageRole(lobby, orders({})), false, "every section");
  assert.equal(canManageRole(floor, orders({})), false, "every section");
  assert.equal(canManageRole(floor, orders({ onRoster: true })), true, "both: the section they are in that day");
  assert.equal(canManageRole(floor, orders({ orderSections: ["gold"] })), false);
  assert.equal(canManageRole(lobby, role({ permissions: { staff: "READ" } })), true, "no orders at all");
});
