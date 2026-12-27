import { test } from "node:test";
import assert from "node:assert/strict";
import { rowScopeFor } from "../src/lib/allocation";
import {
  type Access,
  AREAS,
  can,
  canAllocate,
  canLockStock,
  canManageRole,
  cleanAccess,
  cleanPermissions,
  hasOffice,
  homePath,
  openAreas,
  type Permissions,
  pinSetByAdmin,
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
  assert.deepEqual(openAreas(r).map((a) => a.key), ["products", "cash"]);
});

test("the Super admin has everything, whatever is stored", () => {
  for (const a of AREAS) assert.equal(can(superAdmin, a.key, "EDIT"), true, a.key);
  assert.equal(canLockStock(superAdmin), true);
  assert.equal(homePath(superAdmin), "/admin");
});

test("stored permissions are cleaned: unknown areas and levels dropped, view-only areas never Edit", () => {
  assert.deepEqual(cleanPermissions({ products: "EDIT", nonsense: "EDIT", staff: "ADMIN", audit: "EDIT", activity: "READ" }), { products: "EDIT", audit: "READ", activity: "READ" });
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
  assert.deepEqual(openAreas(store).map((a) => a.key), ["closing", "opening"]);
  assert.deepEqual([canAllocate(officer), canAllocate(tl), canAllocate(cre), canAllocate(store)], [true, true, false, false]);
  assert.equal(rowScopeFor(officer, undefined), "ALL");
});

test("PINs: set by an admin for roles that open an office area, chosen by the person otherwise", () => {
  assert.deepEqual([officer, store, superAdmin, role({ onRoster: true, permissions: { products: "READ" } })].map(pinSetByAdmin), [true, true, true, true]);
  assert.deepEqual([tl, cre, role({ declaresCash: true })].map(pinSetByAdmin), [false, false, false]);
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
