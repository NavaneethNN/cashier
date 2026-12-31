"use client";

import { useSyncExternalStore } from "react";
import { type KeptOrder, readHistory, watchHistory } from "./order-history";

/** The orders this browser keeps, newest first; null until the page is in the browser. */
export const useKeptOrders = (): KeptOrder[] | null => useSyncExternalStore<KeptOrder[] | null>(watchHistory, readHistory, () => null);
