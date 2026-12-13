/**
 * The Vista "Stock Closing Sheet" products and their groups. Names are exactly as
 * printed on the sheets (and in the Vista reports), spelling included, so products are
 * matched to sheet rows by name. Shared by the seed script and the sheet download.
 *
 * VISTA_GROUPS is every sheet product (the Overall sheet's rows, in this order). Each
 * location's sheet shows its own list (SHEET_GROUPS): Gold and Lobby the 43 products of
 * their sheet, the Kitchen the products of the Kitchen's sheet, in its order.
 */

/** Products only the Kitchen has (counted, reported and shown on the Kitchen sheet alone). */
export const KITCHEN_ONLY_PRODUCTS = ["PARATHA", "PIZZA BASE", "SANDWICH SLICE BREAD", "NEW BUN SPL", "NACHOSPACK"];

export const VISTA_GROUPS: { title: string; products: string[] }[] = [
  {
    title: "Bakery Items",
    products: [
      "VEG PUFF",
      "EGG PUFF",
      "SAMOSA",
      "LOUNGE VEGPUFF",
      "PANEER PUFF",
      "BROWINE",
    ],
  },
  {
    title: "MRP Items",
    products: [
      "COCONATA DRINK",
      "MONSTER ULTRA",
      "MONSTER",
      "ZERO COKE TIN",
      "TENDER COCUNUT",
      "THUMS UP TIN",
      "ZERO-1 PANNER ROSE",
      "ZERO-1 LEMON ROSE",
      "ZERO-1 JEERA ROSE",
      "SARAKKU MIX",
      "BANANA CHIP",
      "PEANUT KADLEAI",
      "VEDICA BISLERI",
    ],
  },
  {
    title: "Packing Items",
    products: [
      "MILKSHAKE CUP",
      "COFFEE CUP 250 ML",
      "PRINTED FRIES PLATE",
      "MOCKTAIL CUP",
      "PIZZA BOX",
      "PRINTED BURGER & S/W BOX",
      "MINI LOUNGE POPCORN",
      "PRINTED BOAT BOX",
      "3 CP PLATE",
      "NEW SMALL POPCORN BOX",
      "NEW LARGE POPCORN BOX",
      "NEW REGULAR POPCORN BOX",
      "COFFEE 150",
      "CHATPLATE",
      "900ML CUP",
      "450ML COKE CUP",
      "650ML COKE CUP",
      "300ML COKE CUP",
      "ICE CUP",
      ...KITCHEN_ONLY_PRODUCTS,
    ],
  },
  {
    title: "HD",
    products: [
      "SWIGGY CONTAINER 500 ML",
      "SWIGGY 750 ML CONTAINER",
      "SWIGGY 100 ML CONTAINER",
      "SWIGGY 350 ML PET BOTTEL",
      "MEDIUM COVER",
    ],
  },
];

/** All sheet products, in the Overall sheet's order. */
export const VISTA_PRODUCTS: string[] = VISTA_GROUPS.flatMap((g) => g.products);

/** The Gold and Lobby sheets: the 43 products, without the Kitchen's own. */
const LOCATION_GROUPS = VISTA_GROUPS.map((g) => ({
  title: g.title,
  products: g.products.filter((p) => !KITCHEN_ONLY_PRODUCTS.includes(p)),
}));

/** The Kitchen's Stock Closing Sheet, in its order. */
export const KITCHEN_GROUPS: { title: string; products: string[] }[] = [
  {
    title: "Packing Items",
    products: [
      "MILKSHAKE CUP",
      "PRINTED FRIES PLATE",
      "MOCKTAIL CUP",
      "PIZZA BOX",
      "PRINTED BURGER & S/W BOX",
      "PARATHA",
      "3 CP PLATE",
      "CHATPLATE",
      "PIZZA BASE",
      "SANDWICH SLICE BREAD",
      "NEW BUN SPL",
      "NACHOSPACK",
    ],
  },
  {
    title: "HD",
    products: [
      "SWIGGY CONTAINER 500 ML",
      "SWIGGY 750 ML CONTAINER",
      "SWIGGY 100 ML CONTAINER",
      "SWIGGY 350 ML PET BOTTEL",
      "MEDIUM COVER",
    ],
  },
];

/** The products each sheet lists, under their groups, in Sl. No order. */
export const SHEET_GROUPS: Record<"gold" | "lobby-lounge" | "kitchen" | "overall", { title: string; products: string[] }[]> = {
  gold: LOCATION_GROUPS,
  "lobby-lounge": LOCATION_GROUPS,
  kitchen: KITCHEN_GROUPS,
  overall: VISTA_GROUPS,
};

/** Case- and space-insensitive key used to match a product to a sheet row. */
export const vistaKey = (name: string) =>
  name.replace(/\s+/g, " ").trim().toLowerCase();
