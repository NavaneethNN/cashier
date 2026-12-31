import type { CartLine } from "@kg/qr/cart";

/** How many of an item are in the order, over all its sizes. */
export const countOf = (cart: CartLine[], itemId: string) => cart.reduce((n, l) => (l.itemId === itemId ? n + l.quantity : n), 0);

/** Where an item's photo is served from. */
export const photoUrl = (id: string) => `/api/photo/${id}`;
