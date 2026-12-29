import { test } from "node:test";
import assert from "node:assert/strict";
import type { GuestMenu } from "@kg/qr/orders";
import { cravings, kindOf, pickOne, searchMenu } from "../src/lib/menu";

const size = (name: string, rupees: number) => ({ id: name, name, pricePaise: rupees * 100 });
const category = (name: string, items: (string | { name: string; description?: string; sizes?: ReturnType<typeof size>[]; isAvailable?: boolean })[]) => ({
  id: name,
  name,
  items: items.map((i) => {
    const item = typeof i === "string" ? { name: i } : i;
    return { id: item.name, description: null, pricePaise: 10000, isVeg: true, isAvailable: true, photoId: null, sizes: [], ...item };
  }),
});
const menu: GuestMenu = [
  category("Popcorn", [{ name: "Butter Popcorn", sizes: [size("Small", 230), size("Large", 410)] }]),
  category("Soft Drinks", ["Coke", "Sprite", "Diet Cola", "Cola 1"]),
  category("Finger Food", [{ name: "Peri-Peri French Fries", description: "Spicy" }, "Loaded Fries", "Loaded Nachos", "Classic Veg Puff", "Masala Egg Puff"]),
  category("Main Course", [
    "Schezwan Paneer Sandwich",
    "Spring Vegetable Sandwich",
    "Peppy Paneer Burger",
    "Smoked Tandoori Paneer Pizza",
    "Sriracha Veggie Paradise Pizza",
  ]),
  category("Korean Cheese Corndogs", ["Classic Corndog", "Ramyeon Corndog"]),
  category("Chaat", ["Pani Puri", { name: "Bhel Puri", isAvailable: false }, "Masala Puri"]),
  category("Cold Drinks", ["Signature Cold Coffee", "Lime & Mint Mojito", "Caramel Butterscotch Milkshake"]),
  category("Ice Cream", ["Filter Kaapi Ice Cream", "Mango Swirl Ice Cream"]),
];
const names = (query: string) => searchMenu(menu, query).map((f) => f.item.name);

test("search finds an item by any words of its name, in any order", () => {
  assert.deepEqual(names("pizza"), ["Smoked Tandoori Paneer Pizza", "Sriracha Veggie Paradise Pizza"]);
  assert.deepEqual(names("pizza tandoori"), ["Smoked Tandoori Paneer Pizza"]);
  assert.deepEqual(names("PANEER bur"), ["Peppy Paneer Burger"]);
  assert.deepEqual(names("shake"), ["Caramel Butterscotch Milkshake"]);
  assert.deepEqual(names("  "), []);
});

test("search also reads categories, descriptions and sizes", () => {
  assert.deepEqual(names("soft drinks"), ["Coke", "Sprite", "Diet Cola", "Cola 1"]);
  assert.deepEqual(names("spicy"), ["Peri-Peri French Fries"]);
  assert.deepEqual(names("large popcorn"), ["Butter Popcorn"]);
  assert.deepEqual(names("icecream"), ["Filter Kaapi Ice Cream", "Mango Swirl Ice Cream"]);
});

test("names come before the rest, and what is sold out comes last", () => {
  assert.equal(names("coffee")[0], "Signature Cold Coffee");
  assert.deepEqual(names("puri"), ["Pani Puri", "Masala Puri", "Bhel Puri"]);
});

test("search forgives slips of the finger, but only when nothing matches as typed", () => {
  assert.deepEqual(names("piza"), names("pizza"));
  assert.deepEqual(names("cofee"), ["Signature Cold Coffee"]);
  assert.deepEqual(names("sandwhich"), names("sandwich"));
  assert.deepEqual(names("nahcos"), ["Loaded Nachos"]);
  assert.deepEqual(names("burgers"), ["Peppy Paneer Burger"]);
  assert.deepEqual(names("sprit"), ["Sprite"]);
  assert.deepEqual(names("xyzzy"), []);
  assert.deepEqual(names("bir"), [], "three letters are too few to guess from");
});

test("search knows other words for the same thing", () => {
  assert.deepEqual(names("pepsi"), ["Coke"]);
  assert.deepEqual(names("chips"), ["Peri-Peri French Fries", "Loaded Fries"]);
  assert.deepEqual(names("mocktail"), ["Lime & Mint Mojito"]);
});

test("words to start with are what several items are, without the categories' own words", () => {
  assert.deepEqual(cravings(menu), ["Puri", "Fries", "Puff", "Sandwich", "Pizza"]);
  assert.deepEqual(cravings(menu, 2), ["Puri", "Fries"]);
});

test("a category is something to eat, to drink or sweet", () => {
  assert.deepEqual(
    menu.map((c) => kindOf(c.name)),
    ["eat", "drink", "eat", "eat", "eat", "eat", "drink", "sweet"],
  );
  assert.equal(kindOf("Desserts"), "sweet");
  assert.equal(kindOf("Hot Drinks"), "drink");
});

test("a pick can be ordered, has its smallest size, and isn't the one being changed", () => {
  for (let n = 0; n < 1; n += 0.01) {
    const eat = pickOne(menu, "eat", "Pani Puri", () => n)!;
    assert.ok(eat.item.isAvailable && eat.item.id !== "Pani Puri");
    assert.equal(kindOf(menu.find((c) => c.items.includes(eat.item))!.name), "eat");
  }
  assert.equal(pickOne(menu, "eat", undefined, () => 0)?.size?.name, "Small");
  assert.equal(pickOne([menu[0]!], "drink"), null);
  assert.equal(pickOne([category("Soft Drinks", ["Coke"])], "drink", "Coke"), null);
});
