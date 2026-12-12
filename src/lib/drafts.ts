"use client";

import { useSyncExternalStore } from "react";

/**
 * Unsaved form input kept on this device (localStorage), so a reload, the
 * Back button or closing the browser never loses what was typed.
 *
 * A draft can be tied to a `base`: the version of the record it edits. When
 * the record has changed since (someone else saved), the draft is dropped
 * instead of overwriting newer figures.
 */

const PREFIX = "kgc:draft:";
const EVENT = "kgc-draft";
/** Drafts older than this are forgotten (business days are short). */
const MAX_AGE_MS = 3 * 24 * 3600_000;

type Stored<T> = { at: number; base: string | null; data: T };

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function notify() {
  window.dispatchEvent(new Event(EVENT));
}

/** The stored draft if it is fresh and made for `base`; no side effects (safe during render). */
function peek<T>(key: string, base: string | null): Stored<T> | null {
  const s = storage();
  if (!s) return null;
  try {
    const parsed = JSON.parse(s.getItem(PREFIX + key) ?? "null") as Stored<T> | null;
    if (!parsed || typeof parsed !== "object" || !("data" in parsed)) return null;
    return Date.now() - parsed.at <= MAX_AGE_MS && parsed.base === base ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The saved draft, or null when there is none. A draft that is too old or was
 * made for another version of the record is deleted.
 */
export function loadDraft<T>(key: string, base: string | null = null): T | null {
  const d = peek<T>(key, base);
  if (!d) {
    // Silently: this runs while rendering, and useHasDraft already ignores such drafts.
    try {
      storage()?.removeItem(PREFIX + key);
    } catch {}
  }
  return d ? d.data : null;
}

export function saveDraft<T>(key: string, data: T, base: string | null = null): void {
  const s = storage();
  if (!s) return;
  try {
    const had = s.getItem(PREFIX + key) !== null;
    s.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), base, data } satisfies Stored<T>));
    if (!had) notify();
  } catch {
    /* storage full or disabled: best effort */
  }
}

export function clearDraft(key: string): void {
  const s = storage();
  if (!s || s.getItem(PREFIX + key) === null) return;
  try {
    s.removeItem(PREFIX + key);
  } catch {}
  notify();
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * Whether a usable draft exists (false while server rendering). Pages use it
 * to reopen an editor that was open when the page was left.
 */
export function useHasDraft(key: string | null, base: string | null = null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (key ? peek(key, base) !== null : false),
    () => false,
  );
}

/** Whether any draft whose key starts with `prefix` exists (false while server rendering). */
export function useHasDraftWithPrefix(prefix: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => {
      const s = storage();
      if (!s) return false;
      try {
        for (let i = 0; i < s.length; i++) if (s.key(i)?.startsWith(PREFIX + prefix)) return true;
      } catch {}
      return false;
    },
    () => false,
  );
}
