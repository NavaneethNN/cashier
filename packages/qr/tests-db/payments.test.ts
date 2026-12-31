import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { db } from "@kg/db";
import {
  appSettings,
  auditLogs,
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
  TEST_TABLES,
} from "@kg/db/schema";
import { addPerson, section } from "@kg/testing/people";
import { settled } from "@kg/testing/request";
import { startOnlineCheckout } from "../src/checkout";
import { confirmOnlinePayment, handleRazorpayWebhook } from "../src/online-payments";
import { type Checked, changeOrder, getGuestOrders, getOrder, insertOrder } from "../src/orders";
import { findGuestPayment, findLostPayments } from "../src/payment-safety";
import { giveRefund } from "../src/refunds";
import { seal } from "../src/secret-box";
import { QR_SETTING_KEY } from "../src/settings";
import { makeTestPass } from "../src/test-pass";

/* A guest's payment becomes one order or cash to give back, whichever way the news of it arrives. Razorpay is a stub. */

const KEY_SECRET = "test-key-secret";
const WEBHOOK_SECRET = "test-webhook-secret";
const TOKEN = "test-screen-token";
const LIVE_KEY = "rzp_live_abcdef123456";
const TEST_KEY = "rzp_test_abcdef123456";
const PRICE = 120_00;

type Payment = { id: string; order_id: string; amount: number; currency: string; amount_refunded: number; status: string; created_at: number };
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
function pay(razorpayOrderId: string, { minutesAgo = 0, ...p }: { minutesAgo?: number } & Partial<Payment> = {}): Payment {
  const created_at = Math.floor(Date.now() / 1000) - minutesAgo * 60;
  const payment = {
    id: `pay_${payments.length + 1}`,
    order_id: razorpayOrderId,
    amount: PRICE,
    currency: "INR",
    amount_refunded: 0,
    status: "captured",
    created_at,
    ...p,
  };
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

type Input = Parameters<typeof startOnlineCheckout>[0];
const start = (itemId: string, quantity: number, more: Partial<Input> = {}, pass: string | null = null) =>
  startOnlineCheckout(
    {
      token: TOKEN,
      showId: null,
      delivery: "seat",
      seat: "A5",
      guestName: "Guest",
      guestPhone: "",
      notes: "",
      lines: [{ itemId, quantity }],
      totalPaise: PRICE * quantity,
      idempotencyKey: randomUUID(),
      previousKey: null,
      device: randomUUID(),
      ...more,
    },
    pass,
  );

async function checkout(itemId = popcorn, quantity = 1, key: string = randomUUID(), more: Partial<Input> = {}) {
  const started = await start(itemId, quantity, { idempotencyKey: key, ...more });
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
  await db.insert(qrPaymentSettings).values({ keyId: LIVE_KEY, keySecretEnc: seal(KEY_SECRET), webhookSecretEnc: seal(WEBHOOK_SECRET) });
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

test("a guest's history: only with each order's secret, only the last 4 hours, and again only when something changed", async () => {
  const officer = await addPerson("History Officer", "super_admin");
  const [a, b] = [await checkout(), await checkout(popcorn, 2)];
  await browser(pay(a.razorpayOrderId));
  await browser(pay(b.razorpayOrderId, { amount: 2 * PRICE }));
  const [first, second] = [(await ordersOf(a.id))[0]!, (await ordersOf(b.id))[0]!];
  const refs = [first, second].map((o) => ({ id: o.id, key: o.guestKey }));
  const ids = async (asked: typeof refs) => (await getGuestOrders(asked, null)).orders!.map((o) => o.id);
  assert.deepEqual(await ids(refs), [second.id, first.id]);
  // One order's secret doesn't open another, and rubbish is no error.
  assert.deepEqual(await ids([{ id: first.id, key: second.guestKey }, refs[1]!, { id: "-".repeat(36), key: "x" }, { id: "", key: "" }]), [second.id]);
  assert.deepEqual(await getGuestOrders([], null), { version: "", orders: [] });

  const { version } = await getGuestOrders(refs, null);
  assert.deepEqual(await getGuestOrders(refs, version), { version, orders: null });
  await changeOrder((await getOrder(second.id))!, { to: "cancelled", cancelReason: "Sold out" }, officer.id, "QR_ORDER_CANCELLED");
  const cancelled = await getGuestOrders(refs, version);
  assert.equal(cancelled.orders![0]!.status, "cancelled");
  assert.equal(cancelled.orders![0]!.refund?.given, false);
  // The cash given back is news too.
  await giveRefund((await refundsOf(b.id))[0]!.id, officer.id, null);
  assert.equal((await getGuestOrders(refs, cancelled.version)).orders?.[0]!.refund?.given, true);

  const age = (minutes: number) =>
    db
      .update(qrOrders)
      .set({ createdAt: sql`now() - make_interval(mins => ${minutes})` })
      .where(eq(qrOrders.id, first.id));
  await age(4 * 60 - 1);
  assert.deepEqual(await ids(refs), [second.id, first.id]);
  await age(4 * 60);
  assert.deepEqual(await ids(refs), [second.id]);
});

/* ---------------------------------------------------------------- */
/* Trying to order without paying                                    */
/* ---------------------------------------------------------------- */

const useKey = (keyId: string) => db.update(qrPaymentSettings).set({ keyId });
const setTestMode = (enabled: boolean) =>
  db
    .insert(appSettings)
    .values({ key: "test_mode", value: { enabled } })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: { enabled } } });
const backdate = (id: string, minutes: number) =>
  db
    .update(qrOnlinePayments)
    .set({ createdAt: sql`now() - make_interval(mins => ${minutes})` })
    .where(eq(qrOnlinePayments.id, id));
const realOrders = () => db.$count(qrOrders);

test("test payments make orders while test keys are saved, and stop once live keys are", async () => {
  await useKey(TEST_KEY);
  let waiting: Awaited<ReturnType<typeof checkout>>;
  try {
    const c = await checkout();
    assert.equal((await browser(pay(c.razorpayOrderId))).kind, "order");
    waiting = await checkout();
  } finally {
    await useKey(LIVE_KEY);
  }
  // Opened with test keys, "paid" once live keys are in use: no way in.
  const p = pay(waiting.razorpayOrderId);
  const before = await realOrders();
  await assert.rejects(browser(p));
  await assert.rejects(webhook(p));
  assert.equal(await findGuestPayment(waiting.key), null);
  await findLostPayments(REAL_TABLES);
  await assert.rejects(start(popcorn, 1, { idempotencyKey: waiting.key }), /too long/);
  assert.equal(await realOrders(), before);
  // The same phone can order again, with real money.
  assert.equal((await start(popcorn, 1, { previousKey: waiting.key })).kind, "pay");
});

test("a test order may use test keys, and stays with the test data", async () => {
  await Promise.all([useKey(TEST_KEY), setTestMode(true)]);
  try {
    const before = await realOrders();
    const started = await start(popcorn, 1, {}, makeTestPass());
    assert.ok(started.kind === "pay");
    assert.equal((await browser(pay(started.razorpayOrderId))).kind, "order");
    assert.equal(await realOrders(), before);
    assert.equal(await db.$count(TEST_TABLES.qrOrders), 1);
  } finally {
    await Promise.all([useKey(LIVE_KEY), setTestMode(false)]);
  }
});

test("a webhook signed with a stolen secret makes nothing: Razorpay itself is asked", async () => {
  const c = await checkout();
  const never = { id: "pay_never", order_id: c.razorpayOrderId, amount: PRICE, currency: "INR", amount_refunded: 0, status: "captured", created_at: 1 };
  await assert.rejects(webhook(never));
  // A real payment of this account, but one that failed.
  const failed = pay(c.razorpayOrderId, { status: "failed" });
  await assert.rejects(webhook({ ...failed, status: "captured" }));
  assert.equal((await ordersOf(c.id)).length + (await refundsOf(c.id)).length, 0);
});

test("a payment that failed, went back, was for another order or in another currency makes nothing", async () => {
  const [c, other] = await Promise.all([checkout(), checkout()]);
  const bad = [
    pay(c.razorpayOrderId, { status: "failed" }),
    pay(c.razorpayOrderId, { status: "created" }),
    pay(c.razorpayOrderId, { status: "refunded", amount_refunded: PRICE }),
    pay(c.razorpayOrderId, { amount_refunded: 50_00 }),
    pay(c.razorpayOrderId, { currency: "USD" }),
  ];
  for (const p of bad) await assert.rejects(browser(p), p.id);
  // Properly signed for this order, but Razorpay says it paid for another one.
  const elsewhere = pay(other.razorpayOrderId);
  const signature = sign(KEY_SECRET, `${c.razorpayOrderId}|${elsewhere.id}`);
  await assert.rejects(confirmOnlinePayment({ razorpayOrderId: c.razorpayOrderId, razorpayPaymentId: elsewhere.id, signature }));
  assert.equal(await findGuestPayment(c.key), null);
  assert.equal((await ordersOf(c.id)).length, 0);
});

test("the server's own code can't save an order for a checkout that isn't paid", async () => {
  const c = await checkout();
  const [row] = await db.select().from(qrOnlinePayments).where(eq(qrOnlinePayments.id, c.id));
  await assert.rejects(insertOrder(REAL_TABLES, row!.request as Checked, { id: c.id, paidAt: new Date() }), /QR_NOT_PAID/);
  // Paid, but the order would be for more than was paid.
  const paid = await checkout();
  await db.update(qrOnlinePayments).set({ status: "paid", razorpayPaymentId: "pay_x1", paidAt: new Date() }).where(eq(qrOnlinePayments.id, paid.id));
  await assert.rejects(
    insertOrder(REAL_TABLES, { ...(row!.request as Checked), subtotalPaise: 5 * PRICE }, { id: paid.id, paidAt: new Date() }),
    /QR_NOT_PAID/,
  );
  assert.equal((await ordersOf(c.id)).length + (await ordersOf(paid.id)).length, 0);
});

test("the database itself refuses an unpaid order, and one payment on two checkouts", async () => {
  const [screen] = await db.select({ id: qrScreens.id }).from(qrScreens);
  const c = await checkout();
  const order = (idempotencyKey: string, subtotalPaise = PRICE) =>
    db.insert(qrOrders).values({
      businessDate: "2020-01-01",
      number: 1,
      screenId: screen!.id,
      delivery: "collect",
      guestName: "Forged",
      subtotalPaise,
      idempotencyKey,
      guestKey: "forged-forged-forged",
      paidAt: new Date(),
      paymentMethod: "online",
    });
  const refused = (e: unknown) => /KGL02/.test(JSON.stringify([(e as { code?: string }).code, (e as { cause?: { code?: string } }).cause?.code]));
  await assert.rejects(order(randomUUID()), refused);
  await assert.rejects(order(`pay-${randomUUID()}`), refused);
  await assert.rejects(order(`pay-${c.id}`), refused);
  // Paid with a test key, while live keys are saved.
  const paid = { status: "paid", razorpayPaymentId: "pay_x2", paidAt: new Date() };
  await db
    .update(qrOnlinePayments)
    .set({ ...paid, keyId: TEST_KEY })
    .where(eq(qrOnlinePayments.id, c.id));
  await assert.rejects(order(`pay-${c.id}`), refused);
  await db.update(qrOnlinePayments).set({ keyId: LIVE_KEY }).where(eq(qrOnlinePayments.id, c.id));
  await assert.rejects(order(`pay-${c.id}`, 1), refused);
  const second = await checkout();
  await assert.rejects(db.update(qrOnlinePayments).set(paid).where(eq(qrOnlinePayments.id, second.id)));
});

test("forged payment news is written in the audit log, a few times at most", async () => {
  const c = await checkout();
  const forged = () => confirmOnlinePayment({ razorpayOrderId: c.razorpayOrderId, razorpayPaymentId: "pay_forged", signature: "0".repeat(64) });
  for (let i = 0; i < 30; i++) await assert.rejects(forged());
  await settled();
  const rows = await db.select().from(auditLogs).where(eq(auditLogs.action, "QR_PAYMENT_REFUSED"));
  assert.ok(rows.length > 0 && rows.length <= 20, `${rows.length} rows`);
});

/* ---------------------------------------------------------------- */
/* Orders nobody meant to place                                      */
/* ---------------------------------------------------------------- */

test("a price that changed while the menu was open: the guest is told before paying", async () => {
  await assert.rejects(start(popcorn, 2, { totalPaise: PRICE }), /price/i);
  await assert.rejects(start(popcorn, 1, { totalPaise: PRICE + 1 }), /price/i);
});

test("the guest paid, but the page didn't hear of it: paying again finds the order instead", async () => {
  const c = await checkout();
  pay(c.razorpayOrderId);
  // The same order, tapped again.
  const again = await start(popcorn, 1, { idempotencyKey: c.key });
  assert.equal(again.kind, "order");
  // A changed order from the same phone.
  const d = await checkout();
  pay(d.razorpayOrderId);
  const changed = await start(popcorn, 3, { previousKey: d.key });
  assert.equal(changed.kind, "order");
  assert.equal((await ordersOf(d.id)).length, 1);
});

test("a checkout given up for a changed one, charged after all: cash back, not a second order", async () => {
  const first = await checkout();
  const second = await checkout(popcorn, 2, randomUUID(), { previousKey: first.key });
  await browser(pay(second.razorpayOrderId, { amount: 2 * PRICE }));
  const p = pay(first.razorpayOrderId);
  assert.equal((await webhook(p), await refundsOf(first.id)).length, 1);
  assert.equal((await ordersOf(first.id)).length, 0);
  // Without the changed one being paid, the first gets its order as usual.
  const third = await checkout();
  await checkout(popcorn, 2, randomUUID(), { previousKey: third.key });
  await webhook(pay(third.razorpayOrderId));
  assert.equal((await ordersOf(third.id)).length, 1);
});

test("a checkout left open for long can't be paid at its old price any more", async () => {
  const c = await checkout();
  await backdate(c.id, 45);
  await assert.rejects(start(popcorn, 1, { idempotencyKey: c.key }), /too long/);
  // Paid anyway, outside our page: cash back, no order.
  assert.equal((await browser(pay(c.razorpayOrderId))).kind, "refund");
  assert.equal((await ordersOf(c.id)).length, 0);
});

test("one phone changing its order holds a limited item once, and can't sell it out for others by itself", async () => {
  await db.update(qrMenuItems).set({ dailyLimit: 5 }).where(eq(qrMenuItems.id, limited));
  await db.delete(qrOnlinePayments).where(sql`${qrOnlinePayments.request}->'lines'->0->>'itemId' = ${limited}`);
  const device = randomUUID();
  for (const quantity of [1, 2, 1]) await checkout(limited, quantity, randomUUID(), { device });
  await checkout(limited, 4);
  await assert.rejects(checkout(limited, 1), /sold out/);
});

test("checkouts nobody pays for don't close a screen", async () => {
  await db.insert(qrScreens).values({ name: "Screen 2", token: "second-screen-token", seatRows: [{ row: "A", seats: 5 }], displayOrder: 2 });
  await db.execute(sql`insert into qr_rate_limits (key, hits) select 'screen:' || id, 100000 from qr_screens where name = 'Screen 2'`);
  assert.equal((await start(popcorn, 1, { token: "second-screen-token" })).kind, "pay");
});
