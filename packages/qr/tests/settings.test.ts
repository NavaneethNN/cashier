import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanQrSetting } from "../src/settings";

test("QR ordering is off until it is turned on, and guests can order only while it is on", () => {
  const off = cleanQrSetting(undefined);
  assert.equal(off.enabled, false);
  assert.equal(off.guestsCanOrder, false);
  assert.deepEqual(off.deliveries, ["seat", "interval", "collect"]);
  assert.equal(off.useShows, false, "anyone can order at any time until show times are turned on");
  assert.equal(off.workflow, "parts");
  assert.equal(off.paused, false);
  assert.deepEqual(off.windows, { opensMin: 30, closesMin: 10, intervalCutoffMin: 5 });
  assert.equal(cleanQrSetting({ enabled: false, guestsCanOrder: true }).guestsCanOrder, false);
  assert.equal(cleanQrSetting({ enabled: true, guestsCanOrder: true, onlinePayments: true }).guestsCanOrder, true);
  // Paying online is the only way to pay, whatever an older setting said about the counter.
  assert.equal(cleanQrSetting({ enabled: true, guestsCanOrder: true, counterPayments: true }).guestsCanOrder, false);
  assert.equal(cleanQrSetting({ enabled: true, guestsCanOrder: true, onlinePayments: true, deliveries: [] }).guestsCanOrder, false);
  assert.deepEqual(cleanQrSetting({ enabled: true, deliveries: ["seat", "bogus"] }).deliveries, ["seat"]);
  assert.equal(cleanQrSetting({ since: "nope" }).since, null);
});

test("without show times there is no interval, so interval delivery alone can't take orders", () => {
  assert.equal(cleanQrSetting({ enabled: true, guestsCanOrder: true, onlinePayments: true, deliveries: ["interval"] }).guestsCanOrder, false);
  assert.equal(cleanQrSetting({ enabled: true, guestsCanOrder: true, onlinePayments: true, deliveries: ["interval"], useShows: true }).guestsCanOrder, true);
});

test("a pause keeps its message, and the workflow is one of the three", () => {
  const p = cleanQrSetting({ enabled: true, paused: true, pauseNote: ` Back at 6 ${"x".repeat(200)}` });
  assert.equal(p.paused, true);
  assert.equal(p.pauseNote!.length, 160);
  assert.equal(cleanQrSetting({ paused: false, pauseNote: "old" }).pauseNote, null);
  assert.equal(cleanQrSetting({ workflow: "separate" }).workflow, "separate");
  assert.equal(cleanQrSetting({ workflow: "bogus" }).workflow, "parts");
});

test("other sections' items: picked up and without the guest unless turned off", () => {
  const d = cleanQrSetting({ enabled: true });
  assert.deepEqual([d.pickupStep, d.hideGuest, d.handledBy], [true, true, {}]);
  const s = cleanQrSetting({ pickupStep: false, hideGuest: false, handledBy: { kitchen: "lobby" } });
  assert.deepEqual([s.pickupStep, s.hideGuest, s.handledBy], [false, false, { kitchen: "lobby" }]);
});

test("a section without deliveries takes no orders, its own or another section's", () => {
  assert.deepEqual(cleanQrSetting({}).noDeliveries, []);
  assert.deepEqual(cleanQrSetting({ noDeliveries: "box" }).noDeliveries, []);
  const s = cleanQrSetting({ noDeliveries: ["lobby", "box", "box", 7, ""], handledBy: { kitchen: "lobby", box: "gold", lounge: "gold" } });
  assert.deepEqual(s.noDeliveries, ["box", "lobby"]);
  assert.deepEqual(s.handledBy, { lounge: "gold" });
});
