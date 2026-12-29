import { test } from "node:test";
import assert from "node:assert/strict";
import { AREAS, cleanAccess, menuAreas, openAreas } from "../src/lib/permissions";

test("QR pages stay out of the menu while QR ordering is off, and no existing role opens them", () => {
  const superAdmin = cleanAccess({
    isSuper: true,
    permissions: {},
    onRoster: false,
    countsStock: false,
    declaresCash: false,
    teamLeader: false,
    locksStock: false,
  });
  const qrKeys = AREAS.filter((a) => a.group === "qr").map((a) => a.key);
  assert.deepEqual(qrKeys, ["qr_orders", "qr_sales", "qr_menu", "qr_upsell", "qr_screens"]);
  assert.ok(openAreas(superAdmin).some((a) => a.key === "qr_menu"));
  assert.ok(!menuAreas(superAdmin, false).some((a) => qrKeys.includes(a.key as (typeof qrKeys)[number])));
  assert.ok(menuAreas(superAdmin, true).some((a) => a.key === "qr_screens"));
  // A role saved before QR ordering (no QR keys) opens none of the QR pages.
  const dutyOfficer = cleanAccess({
    isSuper: false,
    permissions: { roster: "EDIT", closing: "EDIT", settings: "EDIT" },
    onRoster: true,
    countsStock: true,
    declaresCash: true,
    teamLeader: false,
    locksStock: true,
  });
  assert.ok(!openAreas(dutyOfficer).some((a) => qrKeys.includes(a.key as (typeof qrKeys)[number])));
  assert.deepEqual(menuAreas(dutyOfficer, true), menuAreas(dutyOfficer, false));
});
