import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const src = join(__dirname, "..", "src");
const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
const read = (f: string) => readFileSync(join(src, f), "utf8");

/* This app is open to the public: nothing in it may act for a signed-in person. */

test("the ordering app never reads a staff session or imports the cashier app", () => {
  assert.ok(files.length > 5);
  for (const f of files) assert.doesNotMatch(read(f), /next\/headers|cookies\(|getSession|apps\/cashier|@kg\/cashier/, f);
});

test("it never uses the staff's order functions", () => {
  for (const f of files)
    assert.doesNotMatch(
      read(f),
      /\b(changeOrder|giveRefund|getRefundsDue|getOpenOrders|getLeftOpen|getDayOrders|getOnlinePayments|getOrder|getPaymentSetup|makeTestPass)\b/,
      f,
    );
});

test("the only POST route is the Razorpay webhook, which checks its signature", () => {
  const writers = files.filter((f) => /export (async )?function (POST|PUT|PATCH|DELETE)\b/.test(read(f)));
  assert.deepEqual(writers, [join("app", "api", "razorpay", "route.ts")]);
  assert.match(read(writers[0]!), /x-razorpay-signature/);
});

test("nothing here can call a checkout paid, or read the Razorpay keys", () => {
  for (const f of files) assert.doesNotMatch(read(f), /\b(fulfil|collected|settledAs|capturePayment|loadPaymentKeys|qrOnlinePayments)\b/, f);
});

test("guests pay with Razorpay only: nothing here places an unpaid order", () => {
  for (const f of files) assert.doesNotMatch(read(f), /\b(placeOrder|placeQrOrder|insertOrder)\b|pay at the counter|pay later/i, f);
});
