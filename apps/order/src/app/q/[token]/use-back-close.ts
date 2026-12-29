import { useEffect, useRef } from "react";

/**
 * The phone's Back button closes what is open (a sheet, the search, the cart) instead of leaving the menu.
 * While `open`, one step is added to the history; Back takes it away and closes. Closing any other way takes
 * the step away too, so Back after that still does what the guest expects. Layers nest: Back closes the top one.
 */
export function useBackClose(open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const layer = Math.random().toString(36).slice(2);
    const state = (window.history.state ?? {}) as Record<string, unknown>;
    window.history.pushState({ ...state, layer }, "");
    let popped = false;
    const back = () => {
      if ((window.history.state as { layer?: string } | null)?.layer === layer) return;
      popped = true;
      close.current();
    };
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("popstate", back);
      if (!popped && (window.history.state as { layer?: string } | null)?.layer === layer) window.history.back();
    };
  }, [open]);
}
