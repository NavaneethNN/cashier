"use client";

import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * Shows the sheet over the whole window. Esc leaves full screen, except when it is
 * cancelling a cell edit, clearing the search or closing a dialog (those come first).
 */
export function FullScreen({ label, onOpenChange, children }: { label: string; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest("[data-cell-editor]")) return;
      if (target instanceof HTMLInputElement && target.type === "search" && target.value) return;
      if (document.querySelector('[role="dialog"]:not([data-sheet-full-screen]), [role="alertdialog"]')) return;
      e.preventDefault();
      onOpenChange(false);
    };
    // Capture: runs before the dialog or editor that the key may be meant for has closed.
    window.addEventListener("keydown", onKey, true);
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey, true);
      html.style.overflow = overflow;
    };
  }, [onOpenChange]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-sheet-full-screen
      data-testid="closing-full-screen-view"
      className="fixed inset-0 z-50 flex flex-col bg-card pb-[env(safe-area-inset-bottom)]"
    >
      {children}
    </div>,
    document.body,
  );
}
