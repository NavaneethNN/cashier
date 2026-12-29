import { SHEET_GROUPS, VISTA_GROUPS, vistaKey } from "./vista-products";

/**
 * The Stock Closing products and their categories (Admin → Products → Categories), as the
 * sheets use them. Pure, so it is unit-tested; src/lib/data/catalog.ts reads it from the
 * database.
 *
 * A product with a category is a Stock Closing product: every sheet is worked out with one
 * row per such product (`products`, active or not, in category order), and each sheet lists
 * the active ones it holds (`sheets`): Gold, Lobby + Lounge and Kitchen their products of the
 * original paper sheets plus any product ticked for one of their sections; the Overall all of
 * them. A product without a category is not on the Stock Closing Sheet.
 */

export type CatalogGroup = { title: string; products: string[] };

export type SheetListKey = "gold" | "lobby-lounge" | "kitchen" | "overall";

export type Catalog = {
  /** Every Stock Closing product under its category, in order: the rows every sheet is worked out with. */
  groups: CatalogGroup[];
  /** The same products, flat. */
  products: string[];
  /** What each sheet lists, under its categories, in Sl. No order. */
  sheets: Record<SheetListKey, CatalogGroup[]>;
};

/** The sections each location's sheet holds. */
const SHEET_SLUGS: Record<Exclude<SheetListKey, "overall">, string[]> = {
  gold: ["gold"],
  "lobby-lounge": ["lobby", "lounge"],
  kitchen: ["kitchen"],
};

type LocationKey = Exclude<SheetListKey, "overall">;

const nonEmpty = (groups: CatalogGroup[]) => groups.filter((g) => g.products.length > 0);

function makeCatalog(groups: CatalogGroup[], sheets: Record<SheetListKey, CatalogGroup[]>): Catalog {
  const master = nonEmpty(groups);
  return {
    groups: master,
    products: master.flatMap((g) => g.products),
    sheets: {
      gold: nonEmpty(sheets.gold),
      "lobby-lounge": nonEmpty(sheets["lobby-lounge"]),
      kitchen: nonEmpty(sheets.kitchen),
      overall: nonEmpty(sheets.overall),
    },
  };
}

/** The sheets as they were before categories (the four groups of the paper sheets): used when nothing else is given, and for sheets locked before categories. */
export const DEFAULT_CATALOG: Catalog = makeCatalog(VISTA_GROUPS, SHEET_GROUPS);

/** Each location's products on the paper sheets (by vistaKey): they stay on the sheet even when not ticked for its sections. */
const PAPER_SHEET_KEYS: Record<LocationKey, Set<string>> = {
  gold: new Set(SHEET_GROUPS.gold.flatMap((g) => g.products).map(vistaKey)),
  "lobby-lounge": new Set(SHEET_GROUPS["lobby-lounge"].flatMap((g) => g.products).map(vistaKey)),
  kitchen: new Set(SHEET_GROUPS.kitchen.flatMap((g) => g.products).map(vistaKey)),
};

export type CatalogInput = {
  categories: { id: string; name: string; displayOrder: number }[];
  products: { name: string; isActive: boolean; categoryId: string | null; categoryOrder: number | null }[];
  /** Active section assignments: product name and section slug. */
  ticks: { name: string; slug: string }[];
};

const byOrderThenName =
  <T>(order: (t: T) => number | null, name: (t: T) => string) =>
  (a: T, b: T) => {
    const x = order(a);
    const y = order(b);
    if (x !== y) return x === null ? 1 : y === null ? -1 : x - y;
    return name(a).localeCompare(name(b));
  };

/** The catalog from the categories, the products and their section ticks. */
export function buildCatalog(input: CatalogInput): Catalog {
  const categories = [...input.categories].sort(
    byOrderThenName(
      (c) => c.displayOrder,
      (c) => c.name,
    ),
  );
  const ticked = new Map<string, Set<string>>();
  for (const t of input.ticks) ticked.set(vistaKey(t.name), (ticked.get(vistaKey(t.name)) ?? new Set()).add(t.slug));
  const seen = new Set<string>();
  const inCategory = categories.map((c) => ({
    title: c.name,
    products: input.products
      .filter((p) => p.categoryId === c.id)
      .sort(
        byOrderThenName(
          (p) => p.categoryOrder,
          (p) => p.name,
        ),
      )
      // One row per product name (names are unique, ignoring case and spaces).
      .filter((p) => !seen.has(vistaKey(p.name)) && Boolean(seen.add(vistaKey(p.name)))),
  }));
  const groups = inCategory.map((c) => ({ title: c.title, products: c.products.map((p) => p.name) }));
  const listed = (keep: (p: { name: string }) => boolean) =>
    inCategory.map((c) => ({ title: c.title, products: c.products.filter((p) => p.isActive && keep(p)).map((p) => p.name) }));
  const onLocation = (key: LocationKey) => (p: { name: string }) => {
    const k = vistaKey(p.name);
    return PAPER_SHEET_KEYS[key].has(k) || SHEET_SLUGS[key].some((slug) => ticked.get(k)?.has(slug));
  };
  return makeCatalog(groups, {
    gold: listed(onLocation("gold")),
    "lobby-lounge": listed(onLocation("lobby-lounge")),
    kitchen: listed(onLocation("kitchen")),
    overall: listed(() => true),
  });
}

/**
 * The catalog with more products to work out (those a locked sheet holds that are no longer
 * Stock Closing products, e.g. a category taken off), each added at the end of its group.
 * What the sheets list does not change.
 */
export function withProducts(catalog: Catalog, extra: { name: string; group: string }[]): Catalog {
  const known = new Set(catalog.products.map(vistaKey));
  const add = extra.filter((p) => !known.has(vistaKey(p.name)) && Boolean(known.add(vistaKey(p.name))));
  if (add.length === 0) return catalog;
  const groups = catalog.groups.map((g) => ({ ...g, products: [...g.products] }));
  for (const p of add) {
    let group = groups.find((g) => g.title === p.group);
    if (!group) groups.push((group = { title: p.group, products: [] }));
    group.products.push(p.name);
  }
  return { ...catalog, groups, products: groups.flatMap((g) => g.products) };
}

/** A product's category on the catalog (its group title), or "". */
export const groupOf = (catalog: Catalog, name: string) => catalog.groups.find((g) => g.products.some((p) => vistaKey(p) === vistaKey(name)))?.title ?? "";

/** Every Stock Closing product of the catalog, by vistaKey, in order. */
export const catalogKeys = (catalog: Catalog): string[] => catalog.products.map(vistaKey);
