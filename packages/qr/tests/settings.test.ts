import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanQrSetting } from "../src/settings";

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
