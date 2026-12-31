import { test } from "node:test";
import assert from "node:assert/strict";
import type { GuestMenu, GuestMenuItem } from "@kg/qr/orders";
import { cartLines } from "../src/lib/cart-lines";
import { budgetLine, canPickFrom, fromPrice, photoOf, shownMenu, topPicks } from "../src/lib/menu-layout";

const item = (name: string, rupees: number, more: Partial<GuestMenuItem> = {}): GuestMenuItem => ({
  id: name,
  name,
  description: null,
  pricePaise: rupees * 100,
  isVeg: true,
  isAvailable: true,
  photoId: null,
  sizes: [],
  ...more,
});
const menu: GuestMenu = [
  { id: "p", name: "Popcorn", items: [item("Salted", 150), item("Caramel", 250, { photoId: "ph1" }), item("Cheese", 320, { isAvailable: false })] },
  { id: "d", name: "Soft Drinks", items: [item("Coke", 120), item("Sprite", 120, { isAvailable: false })] },
  { id: "f", name: "Finger Food", items: [item("Chicken Nuggets", 280, { isVeg: false }), item("Fries", 180)] },
];

test("filters keep the office's order, put sold-out last and drop empty categories", () => {
  const shown = shownMenu(menu, { only: "nonveg", budget: false, under: null, sort: "menu" });
  assert.deepEqual(
    shown.map((c) => [c.name, c.items.map((i) => i.name)]),
    [["Finger Food", ["Chicken Nuggets"]]],
  );
  const all = shownMenu(menu, { only: "all", budget: false, under: null, sort: "menu" });
  assert.deepEqual(
    all[0]!.items.map((i) => i.name),
    ["Salted", "Caramel", "Cheese"],
  );
});

test("price sorts go both ways; the budget chip cuts at its line", () => {
  const low = shownMenu(menu, { only: "all", budget: false, under: null, sort: "low" });
  assert.deepEqual(
    low[2]!.items.map((i) => i.name),
    ["Fries", "Chicken Nuggets"],
  );
  const high = shownMenu(menu, { only: "all", budget: false, under: null, sort: "high" });
  assert.deepEqual(
    high[0]!.items.map((i) => i.name),
    ["Caramel", "Salted", "Cheese"],
  );
  const under = shownMenu(menu, { only: "all", budget: true, under: 20000, sort: "menu" });
  assert.deepEqual(
    under.map((c) => c.items.map((i) => i.name)),
    [["Salted"], ["Coke", "Sprite"], ["Fries"]],
  );
});

test("the budget line needs six items that can be ordered, and splits them", () => {
  assert.equal(budgetLine(menu.flatMap((c) => c.items)), null);
  const many = [100, 120, 150, 180, 250, 300, 350].map((r) => item(`x${r}`, r));
  assert.equal(budgetLine(many), 15000);
});

test("quick picks: one from each category first (a photo first), then more", () => {
  assert.deepEqual(
    topPicks(menu).map((p) => p.item.name),
    ["Caramel", "Coke", "Chicken Nuggets", "Salted", "Fries"],
  );
  assert.equal(topPicks(menu, 2).length, 2);
});

test("category photo, from-price, and whether Pick for me helps", () => {
  assert.equal(photoOf(menu[0]!), "ph1");
  assert.equal(photoOf(menu[1]!), null);
  assert.equal(fromPrice(menu[0]!), 15000);
  assert.equal(canPickFrom(menu), true);
  assert.equal(canPickFrom([menu[0]!]), false);
});

test("cart lines: one per item, or one per size with the size in its name", () => {
  const lines = cartLines([item("Coke", 120), item("Popcorn", 200, { sizes: [{ id: "s", name: "Small", pricePaise: 20000 }] })]);
  assert.equal(lines.get("Coke")?.pricePaise, 12000);
  assert.equal(lines.size, 2);
  const [, sized] = [...lines];
  assert.equal(sized![1].pricePaise, 20000);
  assert.match(sized![1].name, /Popcorn/);
});
