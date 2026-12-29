import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, createPublicKey, verify } from "node:crypto";
import { keyMode, KEY_ID, sameKind, verifyPaymentSignature, verifyWebhookSignature } from "../src/razorpay";
import { open, seal } from "../src/secret-box";
import { encryptPayload, generateVapidKeys, vapidAuth } from "../src/web-push";

process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-1234";

test("secrets are sealed and opened, and a tampered seal is refused", () => {
  const sealed = seal("rzp-secret-123");
  assert.notEqual(sealed, "rzp-secret-123");
  assert.equal(open(sealed), "rzp-secret-123");
  assert.notEqual(seal("same"), seal("same"));
  const parts = sealed.split(":");
  parts[3] = Buffer.from("tampered").toString("base64");
  assert.throws(() => open(parts.join(":")));
  assert.throws(() => open("plain text"));
});

test("Razorpay signatures: checkout callback and webhook", () => {
  const secret = "key_secret_abc";
  const sig = createHmac("sha256", secret).update("order_1|pay_1").digest("hex");
  assert.equal(verifyPaymentSignature(secret, "order_1", "pay_1", sig), true);
  assert.equal(verifyPaymentSignature(secret, "order_1", "pay_2", sig), false);
  assert.equal(verifyPaymentSignature("other", "order_1", "pay_1", sig), false);
  assert.equal(verifyPaymentSignature(secret, "order_1", "pay_1", "not-hex"), false);
  const body = '{"event":"payment.captured"}';
  const wsig = createHmac("sha256", "hook").update(body).digest("hex");
  assert.equal(verifyWebhookSignature("hook", body, wsig), true);
  assert.equal(verifyWebhookSignature("hook", body + " ", wsig), false);
  // No secret: a call signed with an empty one is refused.
  assert.equal(verifyWebhookSignature("", body, createHmac("sha256", "").update(body).digest("hex")), false);
  assert.ok(KEY_ID.test("rzp_test_AbCdEf123456"));
  assert.ok(!KEY_ID.test("rzp_prod_AbCdEf123456"));
  assert.equal(keyMode("rzp_live_AbCdEf123456"), "live");
  assert.equal(keyMode("rzp_test_AbCdEf123456"), "test");
  assert.equal(sameKind("rzp_test_AbCdEf123456", "rzp_test_ZzZzZz123456"), true);
  assert.equal(sameKind("rzp_test_AbCdEf123456", "rzp_live_AbCdEf123456"), false);
  assert.equal(sameKind(null, "rzp_test_AbCdEf123456"), false);
});

test("web push matches the RFC 8291 example and VAPID tokens verify", () => {
  const out = encryptPayload(
    { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
    "When I grow up, I want to be a watermelon",
    Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"),
    Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"),
  );
  assert.equal(out.subarray(21, 86).toString("base64url"), "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
  assert.ok(out.toString("base64url").endsWith("_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"));
  const keys = generateVapidKeys();
  const header = vapidAuth("https://push.example.test/send/abc", { ...keys, subject: "mailto:ops@example.test" }, 0);
  const [, token] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
  const [h, p, s] = token!.split(".");
  const pub = Buffer.from(keys.publicKey, "base64url");
  const key = createPublicKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") },
  });
  assert.ok(verify("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(s!, "base64url")));
});

import { compareSettlement, parseSettlementCsv } from "../src/settlement";

test("Razorpay settlement report is matched with the day's online payments", () => {
  const csv = [
    "\uFEFFentity_id,type,debit,credit,amount,currency,fee,tax,on_hold,settled,created_at,settled_at,settlement_id,description",
    'pay_A,payment,0,250.00,"250.00",INR,5.00,0.90,0,1,26/12/2026,27/12/2026,setl_1,"QR, order"',
    "pay_B,payment,0,120.50,120.50,INR,2.41,0.43,0,1,26/12/2026,27/12/2026,setl_1,",
    "pay_X,payment,0,99.00,99.00,INR,1.98,0.36,0,1,26/12/2026,27/12/2026,setl_1,",
    "rfnd_1,refund,120.50,0,120.50,INR,0,0,0,1,26/12/2026,27/12/2026,setl_1,",
  ].join("\n");
  const rows = parseSettlementCsv(csv)!;
  assert.equal(rows.length, 4);
  assert.equal(rows[0]!.amountPaise, 25000);
  const r = compareSettlement(rows, [
    { razorpayPaymentId: "pay_A", amountPaise: 25000, status: "paid", orderNumber: 1 },
    { razorpayPaymentId: "pay_B", amountPaise: 12050, status: "refunded", orderNumber: 2 },
    { razorpayPaymentId: "pay_C", amountPaise: 5000, status: "paid", orderNumber: 3 },
    { razorpayPaymentId: null, amountPaise: 7000, status: "created", orderNumber: null },
  ]);
  assert.equal(r.matched, 2);
  assert.equal(r.matchedPaise, 37050);
  assert.equal(r.feesPaise, 741);
  assert.deepEqual([r.refunds, r.refundsPaise], [1, 12050], "refunds made in Razorpay itself are counted");
  assert.deepEqual(r.notSettled, [{ orderNumber: 3, paymentId: "pay_C", amountPaise: 5000 }]);
  assert.deepEqual(r.notInApp, [{ paymentId: "pay_X", amountPaise: 9900 }]);
  assert.equal(parseSettlementCsv("name,amount\nfoo,1"), null);
});

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createRazorpayOrder, paidAt, paysFor, razorpayApi } from "../src/razorpay";
import * as razorpay from "../src/razorpay";

test("each Razorpay order asks for automatic capture, and nothing here can refund", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    calls.push({ url: req.url!, body: JSON.parse(body) });
    res.setHeader("content-type", "application/json").end('{"id":"order_1"}');
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.RAZORPAY_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await createRazorpayOrder({ keyId: "rzp_test_abcdef", keySecret: "secret" }, 25000, "row-1");
  } finally {
    delete process.env.RAZORPAY_API_URL;
    server.closeAllConnections();
    server.close();
  }
  assert.equal(calls[0]!.url, "/v1/orders");
  assert.deepEqual(calls[0]!.body, {
    amount: 25000,
    currency: "INR",
    receipt: "row-1",
    payment: { capture: "automatic", capture_options: { automatic_expiry_period: 15, refund_speed: "normal" } },
  });
  assert.deepEqual(
    Object.keys(razorpay).filter((name) => /refund/i.test(name)),
    [],
  );
  assert.equal(paidAt({ created_at: 1_766_000_000 })!.toISOString(), new Date(1_766_000_000_000).toISOString());
  assert.equal(paidAt({}), null);
});

test("only a stand-in on this computer can replace Razorpay", () => {
  const real = "https://api.razorpay.com";
  assert.equal(razorpayApi("http://127.0.0.1:4010"), "http://127.0.0.1:4010");
  assert.equal(razorpayApi("http://localhost:4010"), "http://localhost:4010");
  for (const url of ["", "https://evil.example", "http://127.0.0.1.evil.example", "http://127.0.0.1:80@evil.example", "http://localhost.evil.example:80"])
    assert.equal(razorpayApi(url), real, url);
});

test("a payment counts only for its own order, in full, in rupees, with nothing sent back", () => {
  const checkout = { razorpayOrderId: "order_1", amountPaise: 25000 };
  const good = { id: "pay_1", status: "captured" as const, amount: 25000, currency: "INR", amount_refunded: 0, order_id: "order_1" };
  assert.equal(paysFor(good, checkout), true);
  for (const wrong of [
    { amount: 24999 },
    { amount: 25001 },
    { currency: "USD" },
    { currency: undefined },
    { amount_refunded: 1 },
    { order_id: "order_2" },
    { order_id: null },
  ])
    assert.equal(paysFor({ ...good, ...wrong }, checkout), false, JSON.stringify(wrong));
  assert.equal(paysFor({ ...good, order_id: null }, { ...checkout, razorpayOrderId: null }), false);
});
