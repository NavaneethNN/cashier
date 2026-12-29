import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { db } from "@kg/db";
import { qrPaymentSettings } from "@kg/db/schema";
import { addPerson, type Person } from "@kg/testing/people";
import { removeRazorpayKeys, saveRazorpayKeys } from "@/actions/qr-payments";

/* Going live, and not going back to test payments by mistake. Razorpay is a stub that accepts every key. */

const razorpay = createServer((_, res) => res.setHeader("content-type", "application/json").end('{"items":[]}'));
let owner: Person;
const save = (keyId: string) => owner.does(() => saveRazorpayKeys({ keyId, keySecret: "a-key-secret" }));
const saved = async () => (await db.select({ keyId: qrPaymentSettings.keyId }).from(qrPaymentSettings))[0]?.keyId;

before(async () => {
  await new Promise<void>((done) => razorpay.listen(0, "127.0.0.1", done));
  process.env.RAZORPAY_API_URL = `http://127.0.0.1:${(razorpay.address() as AddressInfo).port}`;
  owner = await addPerson("Owner", "super_admin");
});
after(() => {
  razorpay.closeAllConnections();
  razorpay.close();
});

test("test keys give way to live keys, and don't come back over them", async () => {
  assert.equal((await save("rzp_test_abcdef123456")).ok, true);
  assert.equal((await save("rzp_live_abcdef123456")).ok, true);
  const back = await save("rzp_test_abcdef123456");
  assert.ok(!back.ok && /remove the live keys first/.test(back.error));
  assert.equal(await saved(), "rzp_live_abcdef123456");
  // New live keys are fine, and so is testing again after removing them.
  assert.equal((await save("rzp_live_second123456")).ok, true);
  assert.equal((await owner.does(() => removeRazorpayKeys())).ok, true);
  assert.equal((await save("rzp_test_abcdef123456")).ok, true);
});
