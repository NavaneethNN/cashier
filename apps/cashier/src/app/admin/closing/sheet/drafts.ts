"use client";

import { type AdjustField, type ClosingRow, rowField } from "@/lib/closing-sheet";
import { vistaKey } from "@/lib/vista-products";
import type { LocationData } from "./types";

/** Where a typed value is kept on the device (Physical closing keeps its original key). */
export const draftKey = (data: LocationData, row: ClosingRow, field: AdjustField) =>
  `closing:${data.date}:${data.period}:${data.sheet}:${vistaKey(row.name)}${field === "physical" ? "" : `:${field}`}`;

export const fieldText = (row: ClosingRow, field: AdjustField) => {
  const { value } = rowField(row, field);
  return value === null ? "" : String(value);
};

/** The figure a draft was typed over (the staff's or the admin's value); a draft for another figure is dropped. */
export const draftBase = (row: ClosingRow, field: AdjustField) => `${rowField(row, field).adjusted ? "a" : "s"}:${fieldText(row, field)}`;
