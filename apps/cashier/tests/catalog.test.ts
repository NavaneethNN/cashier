import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatalog, catalogKeys, type CatalogInput, DEFAULT_CATALOG, groupOf, withProducts } from "../src/lib/catalog";
import { fillVistaSheet } from "../src/lib/vista-sheet";
import { sheetRows } from "../src/lib/closing-sheet";
import { KITCHEN_ONLY_PRODUCTS, SHEET_GROUPS, VISTA_GROUPS, VISTA_PRODUCTS, vistaKey } from "../src/lib/vista-products";

/** The live data after the migration: the paper sheets' groups, plus three products counted but not on the sheet. */
function seeded(): CatalogInput {
  const extra: Record<string, string[]> = { "Bakery Items": ["KOREAN CHEESE BUN"], "MRP Items": ["MAAZA", "PULPY ORANGE"] };
  const categories = VISTA_GROUPS.map((g, i) => ({ id: `c${i}`, name: g.title, displayOrder: i + 1 }));
  const products = VISTA_GROUPS.flatMap((g, i) =>
    [...g.products, ...(extra[g.title] ?? [])].map((name, k) => ({ name, isActive: true, categoryId: `c${i}`, categoryOrder: k + 1 })),
  );
  products.push({ name: "Water Bottle", isActive: false, categoryId: null as unknown as string, categoryOrder: null as unknown as number });
  const ticks = [
    ...VISTA_PRODUCTS.filter((n) => !KITCHEN_ONLY_PRODUCTS.includes(n)).flatMap((name) => [
      { name, slug: "gold" },
      { name, slug: "lobby" },
    ]),
    ...KITCHEN_ONLY_PRODUCTS.map((name) => ({ name, slug: "kitchen" })),
    { name: "KOREAN CHEESE BUN", slug: "lobby" },
    { name: "MAAZA", slug: "gold" },
    { name: "MAAZA", slug: "lobby" },
    { name: "PULPY ORANGE", slug: "gold" },
    { name: "PULPY ORANGE", slug: "lobby" },
    { name: "Water Bottle", slug: "gold" },
  ];
  return { categories, products, ticks };
}

const names = (groups: { products: string[] }[]) => groups.flatMap((g) => g.products);

test("the default catalog is the paper sheets", () => {
  assert.deepEqual(DEFAULT_CATALOG.groups, VISTA_GROUPS);
  assert.deepEqual(DEFAULT_CATALOG.products, VISTA_PRODUCTS);
  assert.deepEqual(DEFAULT_CATALOG.sheets.gold, SHEET_GROUPS.gold);
  assert.deepEqual(DEFAULT_CATALOG.sheets.kitchen, SHEET_GROUPS.kitchen);
  assert.deepEqual(DEFAULT_CATALOG.sheets.overall, SHEET_GROUPS.overall);
  assert.equal(catalogKeys(DEFAULT_CATALOG).length, 48);
});

test("categories: the seeded catalog keeps every sheet and adds the three products where they are ticked", () => {
  const c = buildCatalog(seeded());
  assert.deepEqual(
    c.groups.map((g) => g.title),
    ["Bakery Items", "MRP Items", "Packing Items", "HD"],
  );
  assert.equal(c.products.length, 51);
  // A product without a category is not a Stock Closing product.
  assert.ok(!c.products.includes("Water Bottle"));
  assert.deepEqual(c.groups[0].products.at(-1), "KOREAN CHEESE BUN");
  assert.deepEqual(c.groups[1].products.slice(-2), ["MAAZA", "PULPY ORANGE"]);

  const gold = names(c.sheets.gold);
  assert.equal(gold.length, 45);
  assert.deepEqual(
    names(SHEET_GROUPS.gold),
    gold.filter((n) => n !== "MAAZA" && n !== "PULPY ORANGE"),
  );
  assert.ok(!gold.includes("KOREAN CHEESE BUN"));
  const lobby = names(c.sheets["lobby-lounge"]);
  assert.equal(lobby.length, 46);
  assert.ok(lobby.includes("KOREAN CHEESE BUN"));
  // The Kitchen keeps its 17 products, in the categories' order (PARATHA after CHATPLATE).
  const kitchen = names(c.sheets.kitchen);
  assert.deepEqual([...kitchen].sort(), names(SHEET_GROUPS.kitchen).sort());
  assert.deepEqual(kitchen.slice(5, 8), ["3 CP PLATE", "CHATPLATE", "PARATHA"]);
  assert.deepEqual(
    c.sheets.kitchen.map((g) => g.title),
    ["Packing Items", "HD"],
  );
  assert.equal(names(c.sheets.overall).length, 51);
});

test("categories: order, inactive products, empty categories and sheets", () => {
  const c = buildCatalog({
    categories: [
      { id: "b", name: "Drinks", displayOrder: 2 },
      { id: "a", name: "Snacks", displayOrder: 1 },
      { id: "e", name: "Empty", displayOrder: 3 },
    ],
    products: [
      { name: "Cola", isActive: true, categoryId: "b", categoryOrder: 2 },
      { name: "Juice", isActive: true, categoryId: "b", categoryOrder: 1 },
      { name: "Zest", isActive: true, categoryId: "b", categoryOrder: null },
      { name: "Chips", isActive: false, categoryId: "a", categoryOrder: 1 },
      { name: "Nuts", isActive: true, categoryId: null, categoryOrder: null },
    ],
    ticks: [
      { name: "Cola", slug: "gold" },
      { name: "Chips", slug: "gold" },
      { name: "Juice", slug: "kitchen" },
      { name: "Nuts", slug: "gold" },
    ],
  });
  // An empty category is left out; an inactive product is still worked out (its figures stay) but not listed.
  assert.deepEqual(c.groups, [
    { title: "Snacks", products: ["Chips"] },
    { title: "Drinks", products: ["Juice", "Cola", "Zest"] },
  ]);
  assert.deepEqual(c.sheets.gold, [{ title: "Drinks", products: ["Cola"] }]);
  assert.deepEqual(c.sheets.kitchen, [{ title: "Drinks", products: ["Juice"] }]);
  assert.deepEqual(c.sheets["lobby-lounge"], []);
  assert.deepEqual(c.sheets.overall, [{ title: "Drinks", products: ["Juice", "Cola", "Zest"] }]);
  assert.equal(groupOf(c, "cola"), "Drinks");
  assert.equal(groupOf(c, "Nuts"), "");
});

test("categories: products a locked sheet holds are added at the end of their group", () => {
  const c = buildCatalog(seeded());
  const more = withProducts(c, [
    { name: "MAAZA", group: "MRP Items" },
    { name: "OLD JUICE", group: "MRP Items" },
    { name: "GONE", group: "Old group" },
  ]);
  assert.equal(more.products.length, 53);
  assert.equal(more.groups[1].products.at(-1), "OLD JUICE");
  assert.deepEqual(more.groups.at(-1), { title: "Old group", products: ["GONE"] });
  // What the sheets list does not change.
  assert.deepEqual(more.sheets, c.sheets);
  assert.equal(withProducts(c, []), c);
});

test("categories: a new product's count fills its row on the sheets and download rows", () => {
  const c = buildCatalog(seeded());
  const sections = [
    { id: "g", name: "Gold", slug: "gold" },
    { id: "l", name: "Lobby", slug: "lobby" },
    { id: "o", name: "Lounge", slug: "lounge" },
  ];
  const productNames = new Map(c.products.map((n, i) => [`p${i}`, n]));
  const idOf = (name: string) => [...productNames].find(([, n]) => n === name)![0];
  const entry = (sectionId: string, items: [string, number][]) => ({
    sectionId,
    status: "COMPLETED",
    closingStaffName: "A",
    closedAt: null,
    items: items.map(([name, closing]) => ({ productId: idOf(name), productName: name, closing })),
  });
  const sheet = fillVistaSheet({
    key: "lobby-lounge",
    date: "2026-12-25",
    sections,
    entries: [
      entry("l", [
        ["MAAZA", 4],
        ["KOREAN CHEESE BUN", 2],
      ]),
      entry("o", [["MAAZA", 1]]),
    ],
    productNames,
    catalog: c,
  });
  assert.equal(sheet.rows.length, 51);
  const maaza = sheet.rows.find((r) => r.name === "MAAZA")!;
  assert.equal(maaza.physicalClosing, 5);
  assert.equal(maaza.group, "MRP Items");
  assert.equal(sheet.rows.find((r) => vistaKey(r.name) === "korean cheese bun")!.physicalClosing, 2);
});

test("categories: sheet rows follow the categories given, numbered in order", () => {
  const groups = [
    { title: "MRP Items", products: ["MAAZA"] },
    { title: "Bakery Items", products: ["VEG PUFF"] },
  ];
  const blank = {
    inReport: false,
    physical: null,
    physicalOpening: null,
    staffReceipt: null,
    staffRejection: null,
    complimentary: null,
    returnToStore: null,
    note: null,
    changed: [],
  };
  const r = (name: string, group: string) => ({ name, group, slNo: 0, ...blank }) as unknown as Parameters<typeof sheetRows>[1][number];
  const rows = sheetRows(groups, [r("VEG PUFF", "Bakery Items"), r("MAAZA", "MRP Items"), r("SAMOSA", "Bakery Items")]);
  assert.deepEqual(
    rows.map((x) => [x.slNo, x.group, x.name]),
    [
      [1, "MRP Items", "MAAZA"],
      [2, "Bakery Items", "VEG PUFF"],
    ],
  );
});
