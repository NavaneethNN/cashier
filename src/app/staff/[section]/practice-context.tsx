"use client";

import { createContext, useContext } from "react";

type Result =
  | { ok: true; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Practice mode: when provided, the counting screens submit, edit and save the
 * counting order through these local functions instead of the server actions,
 * so a practice count is never stored or shown to the admin.
 */
export type PracticeApi = {
  submitOpening: (input: {
    quantities: Record<string, string>;
  }) => Promise<Result>;
  submitClosing: (input: {
    quantities: Record<string, string>;
  }) => Promise<Result>;
  edit: (input: {
    version: string;
    opening: Record<string, string>;
    closing?: Record<string, string>;
  }) => Promise<Result>;
  saveOrder: (sectionId: string, productIds: string[]) => Promise<Result>;
};

export const PracticeContext = createContext<PracticeApi | null>(null);

export function usePractice(): PracticeApi | null {
  return useContext(PracticeContext);
}
