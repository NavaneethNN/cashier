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
  qrOrders,
  qrPaymentSettings,
  qrRefunds,
  qrScreens,
  qrSpendTargets,
} from "@kg/db/schema";
import { addPerson, section } from "@kg/testing/people";
import { startOnlineCheckout } from "../src/checkout";
import { confirmOnlinePayment } from "../src/online-payments";
import { changeOrder, getOrder } from "../src/orders";
import { seal } from "../src/secret-box";
import { QR_SETTING_KEY } from "../src/settings";
import { askSpendTarget } from "../src/spend-target-ask";

/* A guest's spend target: kept once given, and the money off only for an order that reaches it. Razorpay is a stub. */

const KEY_SECRET = "test-key-secret";
const TOKEN = "spend-target-screen";
const rs = (n: number) => n * 100;

let razorpayOrders = 0;
const paid: { id: string; order_id: string; amount: number }[] = [];
const razorpay = createServer((req, res) => {
  const path = req.url!.split("?")[0]!;
  const send = (body: unknown) => res.setHeader("content-type", "application/json").end(JSON.stringify(body));
  const one = /^\/v1\/payments\/(\w+)(\/capture)?$/.exec(path);
  if (req.method === "POST" && path === "/v1/orders") return send({ id: `order_${++razorpayOrders}` });
  if (one) {
    const p = paid.find((x) => x.id === one[1])!;
    return send({ ...p, currency: "INR", amount_refunded: 0, status: "captured", created_at: Math.floor(Date.now() / 1000) });
  }
  res.writeHead(404).end();
});

const item: Record<string, string> = {};
const device = () => `device-${randomUUID()}`;
type Line = [name: string, quantity: number];
const lines = (list: Line[]) => list.map(([name, quantity]) => ({ itemId: item[name]!, quantity }));
const ask = (list: Line[], who: { device: string; seat?: string }) =>
  askSpendTarget({ token: TOKEN, showId: null, delivery: "seat", seat: who.seat ?? "A5", device: who.device, lines: lines(list) }, null);

/** Opens a checkout and pays exactly what it asks for. */
async function order(list: Line[], who: { device: string; seat?: string }, totalPaise: number, spendTargetId: string | null) {
  const started = await startOnlineCheckout(
    {
      token: TOKEN,
      showId: null,
      delivery: "seat",
      seat: who.seat ?? "A5",
      guestName: "Guest",
      guestPhone: "",
      notes: "",
      lines: lines(list),
      totalPaise,
      idempotencyKey: randomUUID(),
      previousKey: null,
      device: who.device,
      spendTargetId,
    },
    null,
  );
  if (started.kind !== "pay") throw new Error("not reached");
  const p = { id: `pay_${paid.length + 1}`, order_id: started.razorpayOrderId, amount: started.amountPaise };
  paid.push(p);
  const done = await confirmOnlinePayment({
    razorpayOrderId: p.order_id,
    razorpayPaymentId: p.id,
    signature: createHmac("sha256", KEY_SECRET).update(`${p.order_id}|${p.id}`).digest("hex"),
  });
  if (done.kind !== "order") throw new Error("no order");
  const [row] = await db.select().from(qrOrders).where(eq(qrOrders.id, done.order.id));
  const [payment] = await db.select().from(qrOnlinePayments).where(eq(qrOnlinePayments.orderId, done.order.id));
  return { order: row!, amountPaise: payment!.amountPaise };
}

before(async () => {
  await new Promise<void>((done) => razorpay.listen(0, "127.0.0.1", done));
  process.env.RAZORPAY_API_URL = `http://127.0.0.1:${(razorpay.address() as AddressInfo).port}`;
  const lobby = await section("lobby", "Lobby");
  const kitchen = await section("kitchen", "Kitchen");
  await db.insert(appSettings).values({ key: QR_SETTING_KEY, value: { enabled: true, guestsCanOrder: true, onlinePayments: true, spendTarget: true } });
  await db.insert(qrPaymentSettings).values({ keyId: "rzp_live_abcdef123456", keySecretEnc: seal(KEY_SECRET) });
  await db.insert(qrScreens).values({ name: "Screen 2", token: TOKEN, seatRows: [{ row: "A", seats: 20 }], serveSectionId: lobby, displayOrder: 1 });
  const [category] = await db.insert(qrCategories).values({ name: "Snacks", displayOrder: 1 }).returning({ id: qrCategories.id });
  const menu: [string, number, string][] = [
    ["Fries", 220, kitchen],
    ["Ice cream", 130, lobby],
    ["Maaza", 90, lobby],
    ["Chaat", 170, kitchen],
    ["Coke", 190, lobby],
  ];
  const rows = await db
    .insert(qrMenuItems)
    .values(menu.map(([name, price], n) => ({ categoryId: category!.id, name, pricePaise: rs(price), displayOrder: n })))
    .returning({ id: qrMenuItems.id, name: qrMenuItems.name });
  for (const r of rows) item[r.name] = r.id;
  await db.insert(qrMenuItemSections).values(menu.map(([name, , sectionId]) => ({ menuItemId: item[name]!, sectionId })));
});
after(() => void razorpay.close());

test("a target is worked out from the menu and kept: taking items out brings no nearer one", async () => {
  const phone = device();
  const first = await ask([["Fries", 1]], { device: phone, seat: "A1" });
  assert.deepEqual(first && [first.targetPaise, first.rewardPaise], [rs(360), rs(30)], "₹10 past a ₹130 ice cream");
  const again = await ask([["Maaza", 1]], { device: phone, seat: "A1" });
  assert.equal(again?.id, first!.id);
  assert.equal(again?.targetPaise, rs(360));
  const samePlace = await ask([["Coke", 1]], { device: device(), seat: "A1" });
  assert.equal(samePlace?.id, first!.id, "another phone on the same seat gets the same one");
  const elsewhere = await ask([["Coke", 1]], { device: device(), seat: "A2" });
  assert.notEqual(elsewhere?.id, first!.id);
});

test("the money off comes only once the order reaches the target, and only once", async () => {
  const phone = { device: device(), seat: "A3" };
  const target = (await ask([["Fries", 1]], phone))!;
  // ₹220 + ₹130 is ₹10 short: no money off, and a total with it is refused.
  await assert.rejects(
    order(
      [
        ["Fries", 1],
        ["Ice cream", 1],
      ],
      phone,
      rs(320),
      target.id,
    ),
  );
  const reached = await order(
    [
      ["Fries", 1],
      ["Ice cream", 1],
      ["Maaza", 1],
    ],
    phone,
    rs(410),
    target.id,
  );
  assert.equal(reached.amountPaise, rs(410));
  assert.equal(reached.order.subtotalPaise, rs(440));
  assert.equal(reached.order.discountPaise, rs(30));
  const [kept] = await db.select().from(qrSpendTargets).where(eq(qrSpendTargets.id, target.id));
  assert.equal(kept!.orderId, reached.order.id);
  // A second order from the same seat: the target is used, so full price.
  assert.equal((await ask([["Coke", 1]], phone))?.used, true);
  await assert.rejects(order([["Fries", 2]], phone, rs(410), target.id));
  const second = await order([["Fries", 2]], phone, rs(440), target.id);
  assert.equal(second.order.discountPaise, 0);
});

test("a target is only theirs: another seat's phone can't use it", async () => {
  const owner = { device: device(), seat: "A6" };
  const target = (await ask([["Fries", 1]], owner))!;
  await assert.rejects(order([["Fries", 2]], { device: device(), seat: "A7" }, rs(410), target.id));
});

test("cancelling a discounted order gives back its share of what was paid", async () => {
  const officer = await addPerson("Duty Officer", "super_admin");
  const phone = { device: device(), seat: "A9" };
  const target = (await ask([["Fries", 1]], phone))!;
  const { order: made } = await order(
    [
      ["Fries", 1],
      ["Chaat", 1],
      ["Coke", 1],
    ],
    phone,
    rs(550),
    target.id,
  );
  assert.equal(made.discountPaise, rs(30));
  // The kitchen's part (₹390 of ₹580) goes: its share of the ₹30 off stays with the theatre.
  const view = (await getOrder(made.id))!;
  const kitchenPart = view.parts.find((p) => view.items.some((i) => i.partNo === p.partNo && i.name === "Fries"))!;
  const part = await changeOrder(view, { to: "cancelled", partNos: [kitchenPart.partNo], cancelReason: "Out of stock" }, officer.id, "QR_ORDER_CANCELLED");
  assert.equal(part.refundPaise, rs(390) - Math.round((rs(30) * rs(390)) / rs(580)));
  // The rest goes too: all that is left of the ₹550 paid comes back, never more.
  const whole = await changeOrder((await getOrder(made.id))!, { to: "cancelled", cancelReason: "Guest left" }, officer.id, "QR_ORDER_CANCELLED");
  const refunds = await db.select().from(qrRefunds).where(eq(qrRefunds.orderId, made.id));
  assert.equal(
    refunds.reduce((s, r) => s + r.amountPaise, 0),
    rs(550),
  );
  assert.ok(whole.refundPaise > 0);
});

test("switched off: no target", async () => {
  await db
    .update(appSettings)
    .set({ value: { enabled: true, guestsCanOrder: true, onlinePayments: true, spendTarget: false } })
    .where(eq(appSettings.key, QR_SETTING_KEY));
  assert.equal(await ask([["Fries", 1]], { device: device(), seat: "A10" }), null);
});
