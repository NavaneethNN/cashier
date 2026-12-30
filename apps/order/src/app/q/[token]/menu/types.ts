import type { CartLine } from "@kg/qr/cart";
import type { GuestMenu, GuestMenuItem } from "@kg/qr/orders";
import type { Feel } from "@/lib/motion";
import type { Place } from "../upsell-offer";

/** The new cart, how the page should answer the tap that made it, and where on the page it was made (for a suggestion under it). */
export type ChangeCart = (cart: CartLine[], feel: Feel, place?: Place) => void;
/** Opens an item's sheet: its big photo, all of its description and its sizes. */
export type OpenItem = (item: GuestMenuItem) => void;
/** One category of the guest's menu. */
export type Category = GuestMenu[number];
