import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@kg/db";
import {
  appSettings,
  qrCategories,
  qrMenuItems,
  qrMenuItemSections,
  qrOnlinePayments,
  qrOrderItems,
  qrOrders,
  qrPaymentSettings,
  qrRefunds,
  qrScreens,
  REAL_TABLES,
} from "@kg/db/schema";
import { addPerson, section } from "@kg/testing/people";
import { confirmOnlinePayment, handleRazorpayWebhook, startOnlineCheckout } from "../src/online-payments";
import { changeOrder, getOrder } from "../src/orders";
import { findGuestPayment, findLostPayments } from "../src/payment-safety";
import { giveRefund } from "../src/refunds";
import { seal } from "../src/secret-box";
import { QR_SETTING_KEY } from "../src/settings";

/* A guest's payment becomes one order or cash to give back, whichever way the news of it arrives. Razorpay is a stub. */

const KEY_SECRET = "test-key-secret";
const WEBHOOK_SECRET = "test-webhook-secret";
const TOKEN = "test-screen-token";
const PRICE = 120_00;

type Payment = { id: string; order_id: string; amount: number; status: string; created_at: number };
const payments: Payment[] = [];
let orders = 0;

const razorpay = createServer((req, res) => {
  const path = req.url!.split("?")[0]!;
  const send = (body: unknown) => res.setHeader("content-type", "application/json").end(JSON.stringify(body));
  const capture = /^\/v1\/payments\/(\w+)\/capture$/.exec(path);
  const one = /^\/v1\/payments\/(\w+)$/.exec(path);
  const ofOrder = /^\/v1\/orders\/(\w+)\/payments$/.exec(path);
  if (req.method === "POST" && path === "/v1/orders") return send({ id: `order_${++orders}` });
  if (capture)
    return send(
      Object.assign(
        payments.find((p) => p.id === capture[1])!,
        { status: "captured" },
      ),
    );
  if (one) return send(payments.find((p) => p.id === one[1]));
  if (ofOrder) return send({ items: payments.filter((p) => p.order_id === ofOrder[1]) });
  res.writeHead(404).end();
});

/** The guest pays at Razorpay (`minutesAgo`), before the app hears of it. */
function pay(razorpayOrderId: string, { minutesAgo = 0, amount = PRICE, status = "captured" } = {}): Payment {
  const payment = { id: `pay_${payments.length + 1}`, order_id: razorpayOrderId, amount, status, created_at: Math.floor(Date.now() / 1000) - minutesAgo * 60 };
  payments.push(payment);
  return payment;
}
const sign = (secret: string, text: string) => createHmac("sha256", secret).update(text).digest("hex");
/** The guest's browser comes back from Razorpay. */
const browser = (p: Payment) =>
  confirmOnlinePayment({ razorpayOrderId: p.order_id, razorpayPaymentId: p.id, signature: sign(KEY_SECRET, `${p.order_id}|${p.id}`) });
/** Razorpay calls the app. */
function webhook(p: Payment) {
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: p } } });
  return handleRazorpayWebhook(body, sign(WEBHOOK_SECRET, body));
}

let popcorn: string;
let limited: string;

async function checkout(itemId = popcorn, quantity = 1, key: string = randomUUID()) {
  const started = await startOnlineCheckout(
    {
      token: TOKEN,
      showId: null,
      delivery: "seat",
      seat: "A5",
      guestName: "Guest",
      guestPhone: "",
      notes: "",
      lines: [{ itemId, quantity }],
      idempotencyKey: key,
      device: randomUUID(),
    },
    null,
  );
  assert.equal(started.kind, "pay");
  if (started.kind !== "pay") throw new Error("not reached");
  const [row] = await db.select().from(qrOnlinePayments).where(eq(qrOnlinePayments.razorpayOrderId, started.razorpayOrderId));
  return { ...started, key, id: row!.id };
}
const ordersOf = (id: string) =>
  db
    .select()
    .from(qrOrders)
    .where(eq(qrOrders.idempotencyKey, `pay-${id}`));
const refundsOf = (id: string) => db.select().from(qrRefunds).where(eq(qrRefunds.onlinePaymentId, id));

before(async () => {
  await new Promise<void>((done) => razorpay.listen(0, "127.0.0.1", done));
  process.env.RAZORPAY_API_URL = `http://127.0.0.1:${(razorpay.address() as AddressInfo).port}`;
  const lobby = await section("lobby", "Lobby");
  await db.insert(appSettings).values({ key: QR_SETTING_KEY, value: { enabled: true, guestsCanOrder: true, onlinePayments: true } });
  await db.insert(qrPaymentSettings).values({ keyId: "rzp_test_abcdef123456", keySecretEnc: seal(KEY_SECRET), webhookSecretEnc: seal(WEBHOOK_SECRET) });
  await db.insert(qrScreens).values({ name: "Screen 1", token: TOKEN, seatRows: [{ row: "A", seats: 20 }], serveSectionId: lobby, displayOrder: 1 });
  const [category] = await db.insert(qrCategories).values({ name: "Snacks", displayOrder: 1 }).returning({ id: qrCategories.id });
  const items = await db
    .insert(qrMenuItems)
    .values([
      { categoryId: category!.id, name: "Popcorn", pricePaise: PRICE, displayOrder: 1 },
      { categoryId: category!.id, name: "Last Samosa", pricePaise: PRICE, displayOrder: 2, dailyLimit: 1 },
    ])
    .returning({ id: qrMenuItems.id });
  popcorn = items[0]!.id;
  limited = items[1]!.id;
  await db.insert(qrMenuItemSections).values(items.map((i) => ({ menuItemId: i.id, sectionId: lobby })));
});
after(() => void razorpay.close());

test("the price comes from the menu, and there is no order before the payment", async () => {
  const c = await checkout(popcorn, 3);
  assert.equal(c.amountPaise, 3 * PRICE);
  assert.equal((await ordersOf(c.id)).length, 0);
});

test("the browser, the webhook and the app's own check arrive together: one order", async () => {
  const c = await checkout();
  const p = pay(c.razorpayOrderId);
  await Promise.all([browser(p), webhook(p), webhook(p), findGuestPayment(c.key), browser(p)]);
  const made = await ordersOf(c.id);
  assert.equal(made.length, 1);
  assert.equal(made[0]!.subtotalPaise, PRICE);
  assert.equal((await db.select().from(qrOrderItems).where(eq(qrOrderItems.orderId, made[0]!.id))).length, 1);
  assert.equal((await refundsOf(c.id)).length, 0);
});

test("orders paid at the same moment get their own numbers", async () => {
  const checkouts = await Promise.all([1, 2, 3, 4].map(() => checkout()));
  await Promise.all(checkouts.map((c) => browser(pay(c.razorpayOrderId))));
  const numbers = (await Promise.all(checkouts.map((c) => ordersOf(c.id)))).map(([o]) => o!.number);
  assert.equal(new Set(numbers).size, 4);
});

test("the guest closed the browser: the app finds the payment, and collects one the bank only set aside", async () => {
  const c = await checkout();
  const p = pay(c.razorpayOrderId, { status: "authorized" });
  assert.equal((await findGuestPayment(c.key))?.kind, "order");
  assert.equal(p.status, "captured");
  assert.equal((await ordersOf(c.id)).length, 1);
});

test("a payment found too late makes no order: its cash is given back, once", async () => {
  const c = await checkout();
  const p = pay(c.razorpayOrderId, { minutesAgo: 20 });
  await Promise.all([webhook(p), webhook(p), findLostPayments(REAL_TABLES)]);
  assert.equal((await ordersOf(c.id)).length, 0);
  const refunds = await refundsOf(c.id);
  assert.deepEqual(
    refunds.map((r) => [r.kind, r.amountPaise]),
    [["late", PRICE]],
  );
  // The guest comes back afterwards: still no order for money already put down to give back.
  assert.equal((await browser(p)).kind, "refund");
  assert.equal((await ordersOf(c.id)).length, 0);
});

test("a late payment reported while the guest returns: an order or cash, never both", async () => {
  for (let i = 0; i < 5; i++) {
    const c = await checkout();
    const p = pay(c.razorpayOrderId, { minutesAgo: 20 });
    await Promise.all([webhook(p), browser(p)]);
    assert.equal((await ordersOf(c.id)).length + (await refundsOf(c.id)).length, 1);
  }
});

test("a checkout paid twice: one order, and the second payment is given back once", async () => {
  const c = await checkout();
  const [first, second] = [pay(c.razorpayOrderId), pay(c.razorpayOrderId)];
  await browser(first);
  await Promise.all([webhook(second), webhook(second)]);
  assert.equal((await ordersOf(c.id)).length, 1);
  assert.deepEqual(
    (await refundsOf(c.id)).map((r) => [r.kind, r.razorpayPaymentId]),
    [["double", second.id]],
  );
});

test("forged or wrong news of a payment makes nothing", async () => {
  const c = await checkout();
  const p = pay(c.razorpayOrderId, { amount: 1_00 });
  await assert.rejects(confirmOnlinePayment({ razorpayOrderId: p.order_id, razorpayPaymentId: p.id, signature: sign("guess", `${p.order_id}|${p.id}`) }));
  await assert.rejects(handleRazorpayWebhook(JSON.stringify({ event: "payment.captured" }), sign("guess", "x")));
  // Properly signed, but not for the amount of this checkout.
  await assert.rejects(browser(p));
  await assert.rejects(webhook(p));
  assert.equal((await ordersOf(c.id)).length + (await refundsOf(c.id)).length, 0);
});

test("two guests want the last one: only one gets to pay for it", async () => {
  const results = await Promise.allSettled([checkout(limited), checkout(limited)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
});

test("a cancelled order's cash is put down once, and given once", async () => {
  const officer = await addPerson("Duty Officer", "super_admin");
  const c = await checkout(popcorn, 2);
  await browser(pay(c.razorpayOrderId, { amount: 2 * PRICE }));
  const [made] = await ordersOf(c.id);
  const order = (await getOrder(made!.id))!;
  const cancel = () => changeOrder(order, { to: "cancelled", cancelReason: "Sold out" }, officer.id, "QR_ORDER_CANCELLED");
  const cancelled = await Promise.allSettled([cancel(), cancel()]);
  assert.deepEqual(cancelled.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  const refunds = await refundsOf(c.id);
  assert.deepEqual(
    refunds.map((r) => [r.kind, r.amountPaise]),
    [["cancelled", 2 * PRICE]],
  );
  const give = () => giveRefund(refunds[0]!.id, officer.id, null);
  const given = await Promise.allSettled([give(), give()]);
  assert.deepEqual(given.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
});
