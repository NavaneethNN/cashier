"use client";

import { createContext } from "react";
import type { Flash } from "@/lib/closing-live";
import type { Edit } from "./types";

/** Applies an edit to the table at once (inside the transition that saves it). */
export const ApplyEdit = createContext<(edit: Edit) => void>(() => {});

/** The cells highlighted because their figure just changed from outside the sheet. */
export const LiveFlash = createContext<Flash | null>(null);

/** Ticks or unticks the sheet's Prev. shift difference checkbox. */
export const CarryToggle = createContext<{ pending: boolean; shown: boolean | null; set: (on: boolean) => void }>({
  pending: false,
  shown: null,
  set: () => {},
});
