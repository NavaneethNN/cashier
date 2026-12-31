import type { Metadata } from "next";
import { OrderHistory } from "./order-history";

export const metadata: Metadata = { title: "Your orders" };

/**
 * The orders made in this browser in the last hours. There is no sign-in, so the server doesn't know whose page this
 * is: the browser does (lib/order-history.ts). The page itself is the same for everyone, so it opens at once.
 */
export default function OrdersPage() {
  return <OrderHistory />;
}
