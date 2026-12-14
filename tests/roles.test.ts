import { test } from "node:test";
import assert from "node:assert/strict";
import { rowScopeFor } from "../src/lib/allocation";
import { canAllocate, homePath } from "../src/lib/auth/token";
import { canManageRole, isAdminRole, isStaffRole, ROLE_LABEL, usesPin } from "../src/lib/roles";

test("duty officers use the admin pages, not the staff pages", () => {
  assert.equal(isAdminRole("DUTY_OFFICER"), true);
  assert.equal(isAdminRole("ADMIN"), true);
  assert.equal(isAdminRole("TL"), false);
  assert.equal(homePath({ role: "DUTY_OFFICER" }), "/admin");
  assert.equal(homePath({ role: "ADMIN" }), "/admin");
  assert.equal(homePath({ role: "ASSOCIATE" }), "/staff");
  assert.equal(canAllocate("DUTY_OFFICER"), true, "like the admin, they can open the duty allocation");
  assert.equal(rowScopeFor("DUTY_OFFICER", undefined), "ALL");
});

test("duty officers are not floor staff (roster, counts, cash), and sign in with a PIN", () => {
  assert.equal(isStaffRole("DUTY_OFFICER"), false);
  assert.equal(isStaffRole("ADMIN"), false);
  assert.equal(isStaffRole("TL"), true);
  assert.equal(isStaffRole("ASSOCIATE"), true);
  assert.equal(usesPin("DUTY_OFFICER"), true);
  assert.equal(usesPin("ADMIN"), false, "the admin keeps a username and password");
  assert.equal(ROLE_LABEL.DUTY_OFFICER, "Duty officer");
});

test("only the admin manages duty officers; duty officers manage TLs and associates", () => {
  assert.equal(canManageRole("ADMIN", "DUTY_OFFICER"), true);
  assert.equal(canManageRole("ADMIN", "TL"), true);
  assert.equal(canManageRole("DUTY_OFFICER", "DUTY_OFFICER"), false);
  assert.equal(canManageRole("DUTY_OFFICER", "TL"), true);
  assert.equal(canManageRole("DUTY_OFFICER", "ASSOCIATE"), true);
  assert.equal(canManageRole("DUTY_OFFICER", "ADMIN"), false);
  assert.equal(canManageRole("ADMIN", "ADMIN"), false, "nobody manages the admin account here");
  assert.equal(canManageRole("TL", "ASSOCIATE"), false);
});
