/**
 * The Vista "Stock Closing Sheet": its product groups and products, in sheet order
 * (Sl. No 1–43). Names are exactly as printed on the sheet, spelling included, so
 * products are matched to sheet rows by name. Shared by the seed script and the
 * sheet download.
 */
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

/** All sheet products in Sl. No order. */
export const VISTA_PRODUCTS: string[] = VISTA_GROUPS.flatMap((g) => g.products);

/** Case- and space-insensitive key used to match a product to a sheet row. */
export const vistaKey = (name: string) =>
  name.replace(/\s+/g, " ").trim().toLowerCase();
