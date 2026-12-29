import { test } from "node:test";
import assert from "node:assert/strict";
import type { CartLine } from "../src/cart";
import { checkUpsellRule, type GuestUpsell, takeUpsell, upsellExtra, upsellFor, upsellHeadline, type UpsellMenuItem } from "../src/upsell";

const FRIES = "a0000000-0000-4000-8000-000000000001";
const PANEER = "a0000000-0000-4000-8000-000000000002";
const COKE = "a0000000-0000-4000-8000-000000000003";
const SMALL = "b0000000-0000-4000-8000-000000000001";
const LARGE = "b0000000-0000-4000-8000-000000000002";
const DIP = "a0000000-0000-4000-8000-000000000004";

const rule = (over: Partial<GuestUpsell>): GuestUpsell => ({
  id: "r1",
  strategy: "upgrade",
  from: { itemId: FRIES, sizeId: null },
  to: { itemId: PANEER, sizeId: null },
  action: "replace",
  headline: null,
  ...over,
});
const always = () => true;

test("an added item gets its suggestion, once it is in the cart", () => {
  const cart: CartLine[] = [{ itemId: FRIES, quantity: 1 }];
  assert.equal(upsellFor([rule({})], FRIES, cart, always)?.id, "r1");
  assert.equal(upsellFor([rule({})], FRIES, [], always), null, "line already gone");
  assert.equal(upsellFor([rule({})], COKE, [{ itemId: COKE, quantity: 1 }], always), null, "no rule for it");
});

test("a suggestion is skipped when closed, not orderable or already in the cart", () => {
  const cart: CartLine[] = [{ itemId: FRIES, quantity: 1 }];
  assert.equal(upsellFor([rule({})], FRIES, cart, always, new Set(["r1"])), null);
  assert.equal(
    upsellFor([rule({})], FRIES, cart, (key) => key !== PANEER),
    null,
  );
  assert.equal(upsellFor([rule({})], FRIES, [...cart, { itemId: PANEER, quantity: 2 }], always), null);
});

test("a rule for the exact size wins over one for any size", () => {
  const key = `${COKE}|${SMALL}`;
  const cart: CartLine[] = [{ itemId: COKE, sizeId: SMALL, quantity: 1 }];
  const any = rule({ id: "any", from: { itemId: COKE, sizeId: null }, to: { itemId: DIP, sizeId: null }, action: "add" });
  const exact = rule({ id: "exact", from: { itemId: COKE, sizeId: SMALL }, to: { itemId: COKE, sizeId: LARGE } });
  assert.equal(upsellFor([any, exact], key, cart, always)?.id, "exact");
  // The large one added: the exact rule (small only) doesn't apply, the any-size one does.
  assert.equal(upsellFor([any, exact], `${COKE}|${LARGE}`, [{ itemId: COKE, sizeId: LARGE, quantity: 1 }], always)?.id, "any");
});

test("Replace swaps the line in place, keeping its quantity and note", () => {
  const cart: CartLine[] = [
    { itemId: COKE, quantity: 1 },
    { itemId: FRIES, quantity: 3, notes: "extra salt" },
    { itemId: DIP, quantity: 1 },
  ];
  assert.deepEqual(takeUpsell(cart, FRIES, rule({})), [
    { itemId: COKE, quantity: 1 },
    { itemId: PANEER, quantity: 3, notes: "extra salt" },
    { itemId: DIP, quantity: 1 },
  ]);
});

test("Replace to a bigger size of the same item", () => {
  const cart: CartLine[] = [{ itemId: COKE, sizeId: SMALL, quantity: 2 }];
  const r = rule({ from: { itemId: COKE, sizeId: SMALL }, to: { itemId: COKE, sizeId: LARGE } });
  assert.deepEqual(takeUpsell(cart, `${COKE}|${SMALL}`, r), [{ itemId: COKE, sizeId: LARGE, quantity: 2 }]);
});

test("Replace adds to the target when it is in the cart already; Add puts in one more", () => {
  const cart: CartLine[] = [
    { itemId: FRIES, quantity: 2 },
    { itemId: PANEER, quantity: 1 },
  ];
  assert.deepEqual(takeUpsell(cart, FRIES, rule({})), [{ itemId: PANEER, quantity: 3 }]);
  assert.deepEqual(takeUpsell(cart, FRIES, rule({ action: "add" })), [
    { itemId: FRIES, quantity: 2 },
    { itemId: PANEER, quantity: 2 },
  ]);
  assert.deepEqual(takeUpsell([{ itemId: FRIES, quantity: 1 }], FRIES, rule({ action: "add" })), [
    { itemId: FRIES, quantity: 1 },
    { itemId: PANEER, quantity: 1 },
  ]);
});

test("taking a suggestion for a line no longer in the cart changes nothing", () => {
  const cart: CartLine[] = [{ itemId: COKE, quantity: 1 }];
  assert.equal(takeUpsell(cart, FRIES, rule({})), cart);
});

test("what it costs the guest, and the usual headlines", () => {
  assert.equal(upsellExtra("replace", 22000, 26000), 4000);
  assert.equal(upsellExtra("add", 22000, 6000), 6000);
  assert.equal(upsellHeadline({ action: "replace", headline: null }), "Make it premium?");
  assert.equal(upsellHeadline({ action: "add", headline: "  " }), "Goes great with it");
  assert.equal(upsellHeadline({ action: "add", headline: "Add a dip?" }), "Add a dip?");
});

test("rules that can't work are refused before they are saved", () => {
  const items: UpsellMenuItem[] = [
    { id: FRIES, name: "Peri Peri Fries", isActive: true, sizeIds: [] },
    { id: PANEER, name: "Paneer Loaded Fries", isActive: true, sizeIds: [] },
    { id: COKE, name: "Coke", isActive: true, sizeIds: [SMALL, LARGE] },
    { id: DIP, name: "Dip", isActive: false, sizeIds: [] },
  ];
  const ok = (from: [string, string | null], to: [string, string | null]) =>
    checkUpsellRule({ from: { itemId: from[0], sizeId: from[1] }, to: { itemId: to[0], sizeId: to[1] } }, items);
  ok([FRIES, null], [PANEER, null]);
  ok([COKE, SMALL], [COKE, LARGE]);
  ok([COKE, null], [PANEER, null]);
  assert.throws(() => ok([FRIES, null], [COKE, null]), /Pick which size of Coke/);
  assert.throws(() => ok([COKE, SMALL], [COKE, SMALL]), /other than what the guest added/);
  ok([COKE, null], [COKE, LARGE]);
  assert.throws(() => ok([FRIES, null], [DIP, null]), /no longer on the menu/);
  assert.throws(() => ok([FRIES, SMALL], [PANEER, null]), /That size of Peri Peri Fries/);
});
