import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanQrSetting } from "../src/lib/qr/settings.ts";
import { AREAS, cleanAccess, menuAreas, openAreas } from "../src/lib/permissions.ts";

test("QR ordering is off until it is turned on, and guests can order only while it is on", () => {
  const off = cleanQrSetting(undefined);
  assert.equal(off.enabled, false);
  assert.equal(off.guestsCanOrder, false);
  assert.deepEqual(off.deliveries, ["interval", "collect"]);
  assert.deepEqual(off.windows, { opensMin: 30, closesMin: 10, intervalCutoffMin: 5 });
  assert.equal(cleanQrSetting({ enabled: false, guestsCanOrder: true }).guestsCanOrder, false);
  assert.equal(cleanQrSetting({ enabled: true, guestsCanOrder: true }).guestsCanOrder, true);
  assert.equal(cleanQrSetting({ enabled: true, guestsCanOrder: true, deliveries: [] }).guestsCanOrder, false);
  assert.deepEqual(cleanQrSetting({ enabled: true, deliveries: ["seat", "bogus"] }).deliveries, ["seat"]);
  assert.equal(cleanQrSetting({ since: "nope" }).since, null);
});

test("QR pages stay out of the menu while QR ordering is off, and no existing role opens them", () => {
  const superAdmin = cleanAccess({ isSuper: true, permissions: {}, onRoster: false, countsStock: false, declaresCash: false, teamLeader: false, locksStock: false });
  const qrKeys = AREAS.filter((a) => a.group === "qr").map((a) => a.key);
  assert.deepEqual(qrKeys, ["qr_orders", "qr_menu", "qr_screens"]);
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
