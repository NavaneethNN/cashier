import { test } from "node:test";
import assert from "node:assert/strict";
import { anchorPrices, cancelRefund, discountFor, menuPrices, minGap, planTarget, rewardFor } from "../src/spend-target";

const rs = (n: number) => n * 100;
/** The KG Cinemas menu's prices on 29 Dec 2026 (each size its own price). */
const MENU = [
  230, 330, 410, 190, 210, 290, 190, 210, 290, 190, 210, 290, 190, 210, 290, 220, 220, 250, 200, 200, 240, 120, 120, 120, 190, 220, 220, 220, 190, 190, 190,
  190, 220, 270, 290, 200, 200, 170, 170, 170, 170, 170, 170, 170, 170, 170, 130, 130, 130, 190, 190, 190, 170, 170, 170, 170, 190, 190, 190, 100, 190, 190,
  170, 95, 90, 125, 125, 120, 170, 130, 130, 130, 130, 130, 130, 130, 130, 130,
].map(rs);
const target = (cart: number) => {
  const t = planTarget(rs(cart), MENU);
  return t && [t.targetPaise / 100, t.rewardPaise / 100];
};

test("the gap starts just past the cheap end of the menu", () => {
  assert.equal(minGap(MENU), rs(130));
  assert.deepEqual(
    anchorPrices(MENU).map((p) => p / 100),
    [100, 130, 170, 250, 270, 290, 330, 410],
  );
});

test("targets land ₹10 past the item a guest would most likely add", () => {
  assert.deepEqual(target(220), [360, 30], "a ₹130 ice cream leaves ₹10 to go");
  assert.deepEqual(target(430), [570, 50]);
  assert.deepEqual(target(800), [940, 90]);
  assert.deepEqual(target(1120), [1300, 130], "15% of the cart: past a ₹170 chaat");
  assert.deepEqual(target(1800), [2080, 150], "money off stops at ₹150");
  assert.deepEqual(target(3000), [3450, 150], "past the dearest price: 15%, to the next ₹10");
});

test("no single item reaches a target exactly or with one cheap add", () => {
  const cheap = MENU.filter((p) => p < minGap(MENU));
  for (let cart = rs(90); cart <= rs(1500); cart += rs(5)) {
    const t = planTarget(cart, MENU)!;
    const gap = t.targetPaise - cart;
    assert.ok(!MENU.includes(gap), `no item costs exactly the gap at ${cart / 100}`);
    assert.ok(
      cheap.every((p) => p < gap),
      `one cheap item can't close it at ${cart / 100}`,
    );
  }
});

test("nothing to work from: no target", () => {
  assert.equal(planTarget(0, MENU), null);
  assert.equal(planTarget(rs(200), []), null);
});

test("menu prices: each size, available items only", () => {
  const prices = menuPrices([
    { pricePaise: rs(230), isAvailable: true, sizes: [{ pricePaise: rs(230) }, { pricePaise: rs(330) }] },
    { pricePaise: rs(120), isAvailable: false },
    { pricePaise: rs(90), isAvailable: true, sizes: [] },
  ]);
  assert.deepEqual(prices, [rs(230), rs(330), rs(90)]);
});

test("money off only once the order reaches the target", () => {
  const t = { targetPaise: rs(360), rewardPaise: rs(30) };
  assert.equal(discountFor(t, rs(350)), 0);
  assert.equal(discountFor(t, rs(360)), rs(30));
  assert.equal(discountFor(t, rs(900)), rs(30));
  assert.equal(discountFor(null, rs(900)), 0);
  assert.equal(rewardFor(rs(259)), rs(20));
});

test("cancelling parts of a discounted order gives back their share, never more than was paid", () => {
  const order = { subtotalPaise: rs(400), discountPaise: rs(40), refundedPaise: 0 };
  assert.equal(cancelRefund({ ...order, cancelledLinesPaise: rs(100), whole: false }), rs(90));
  assert.equal(cancelRefund({ ...order, cancelledLinesPaise: rs(100), refundedPaise: rs(300), whole: false }), rs(60), "only what is left");
  assert.equal(cancelRefund({ ...order, cancelledLinesPaise: rs(300), refundedPaise: rs(90), whole: true }), rs(270));
  assert.equal(cancelRefund({ subtotalPaise: rs(400), discountPaise: 0, refundedPaise: 0, cancelledLinesPaise: rs(150), whole: false }), rs(150));
});
