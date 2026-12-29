import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { morph } from "@/lib/motion";

/** The view that is the search; "" is the start, any other is a category's id. */
export const SEARCH = "search";

/**
 * What the menu shows. It is in the address too (after the #), so the phone's Back button goes back to the
 * start instead of leaving the menu, and a reload stays where it was.
 */
export function useMenuView() {
  const [at, setAt] = useState<{ view: string; by: "load" | "start" | "tab" | "back" }>({ view: "", by: "load" });
  /** How far the start was scrolled when it was left. */
  const startAt = useRef(0);
  const show = useCallback((next: typeof at) => {
    flushSync(() => setAt(next));
    window.scrollTo(0, next.view ? 0 : startAt.current);
  }, []);
  useEffect(() => {
    const inAddress = () => window.location.hash.slice(1);
    // What a reload keeps is only known in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (inAddress()) setAt({ view: inAddress(), by: "load" });
    const back = (e: PopStateEvent) => {
      const go = () => show({ view: inAddress(), by: "back" });
      // A swipe back on some phones already shows its own movement.
      if (e.hasUAVisualTransition) go();
      else morph(go);
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [show]);

  /** Opens a category or the search from the start: Back returns there. */
  const open = (view: string) => {
    if (at.view === "") startAt.current = window.scrollY;
    window.history.pushState({ inMenu: true }, "", `#${view}`);
    // The search has to be there at once, for the keyboard to come up with it.
    if (view === SEARCH) show({ view, by: "start" });
    else morph(() => show({ view, by: "start" }));
  };
  /** From one category to another: Back still goes to the start. */
  const swap = (view: string) => {
    window.history.replaceState({ inMenu: Boolean((window.history.state as { inMenu?: boolean } | null)?.inMenu) }, "", `#${view}`);
    show({ view, by: "tab" });
  };
  const start = () => {
    if ((window.history.state as { inMenu?: boolean } | null)?.inMenu) return window.history.back();
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    morph(() => show({ view: "", by: "back" }));
  };
  return { ...at, open, swap, start };
}
