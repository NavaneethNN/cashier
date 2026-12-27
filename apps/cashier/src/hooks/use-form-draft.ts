"use client";

import { useEffect, useState } from "react";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";

/**
 * The state of an editor window whose unsaved input survives a reload, Back or closing the browser
 * (lib/drafts.ts). `id` is the record it edits ("new" for a new one); a draft made for an older
 * version of the record is dropped, as `initial` then differs. Use with `useReopenDraft`.
 */
export function useFormDraft<T>(key: string, id: string, initial: T): [T, (next: T | ((f: T) => T)) => void, () => void] {
  const [base] = useState(() => JSON.stringify(initial));
  const [form, setForm] = useState<T>(() => loadDraft<T>(`${key}:form`, base) ?? initial);
  useEffect(() => {
    if (JSON.stringify(form) === base) return discardFormDraft(key);
    saveDraft(`${key}:form`, form, base);
    saveDraft(`${key}:open`, id);
  }, [form, base, key, id]);
  return [form, setForm, () => discardFormDraft(key)];
}

/** Forgets the unsaved input of an editor (its Cancel, or closing it). */
export function discardFormDraft(key: string) {
  clearDraft(`${key}:form`);
  clearDraft(`${key}:open`);
}

/** The record ("new" for a new one) an unsaved draft was left in, to open its editor again; null when there is none. */
export function useReopenDraft(key: string): string | null {
  return useHasDraft(`${key}:open`) ? loadDraft<string>(`${key}:open`) : null;
}
