"use client";

import { useEffect, useRef } from "react";

const START_EVENT = "kg:navigation-start";

/** For code that navigates with router.push (not a link): shows the bar right away. */
export function startNavigationProgress() {
  window.dispatchEvent(new Event(START_EVENT));
}

/**
 * Thin bar at the top of the screen that starts the moment a link is tapped or a
 * filter form is sent, and finishes when the new page is in place (Next updates
 * the browser history at that point). Pure DOM updates: no re-renders while it runs.
 */
export function NavigationProgress() {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    let width = 0;
    let running = false;
    let startHref = "";
    let trickle: ReturnType<typeof setInterval> | undefined;
    let safety: ReturnType<typeof setTimeout> | undefined;
    let hide: ReturnType<typeof setTimeout> | undefined;

    const paint = () => {
      bar.style.transform = `scaleX(${width / 100})`;
    };

    const start = () => {
      if (running) return;
      running = true;
      startHref = location.href;
      clearTimeout(hide);
      bar.style.transition = "none";
      width = 0;
      paint();
      bar.style.opacity = "1";
      // Next frame: jump to 25% so the tap visibly registers, then creep towards 90%.
      requestAnimationFrame(() => {
        bar.style.transition = "transform 300ms ease-out, opacity 200ms linear";
        width = 25;
        paint();
      });
      trickle = setInterval(() => {
        width += (90 - width) * 0.08;
        paint();
      }, 250);
      // A navigation that never commits (cancelled, or a file download) must not leave the bar up.
      safety = setTimeout(done, 15000);
    };

    function done() {
      if (!running) return;
      running = false;
      clearInterval(trickle);
      clearTimeout(safety);
      width = 100;
      paint();
      hide = setTimeout(() => {
        bar!.style.opacity = "0";
        hide = setTimeout(() => {
          bar!.style.transition = "none";
          width = 0;
          paint();
        }, 220);
      }, 180);
    }

    const isNavigatingLink = (a: HTMLAnchorElement, e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
      if (a.target && a.target !== "_self") return false;
      if (a.hasAttribute("download")) return false;
      const raw = a.getAttribute("href");
      if (!raw || raw.startsWith("#") || raw.startsWith("mailto:") || raw.startsWith("tel:")) return false;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return false;
      // File exports (Excel, PDF) download without leaving the page.
      if (url.pathname.startsWith("/api/")) return false;
      // Same page (maybe a different #hash): nothing to load.
      return url.pathname !== location.pathname || url.search !== location.search;
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (a instanceof HTMLAnchorElement && isNavigatingLink(a, e)) start();
    };

    // Plain GET forms (the filter bars) load a new page; server-action forms show their own spinners.
    const onSubmit = (e: SubmitEvent) => {
      if (e.defaultPrevented) return;
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || (form.getAttribute("method") ?? "").toLowerCase() !== "get") return;
      const url = new URL(form.action, location.href);
      // Export forms (/api/...) download a file and stay on the page.
      if (url.origin === location.origin && !url.pathname.startsWith("/api/")) start();
    };

    const urlChanged = () => {
      if (running && location.href !== startHref) done();
    };
    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function (...args) {
      const r = origPush.apply(this, args);
      urlChanged();
      return r;
    };
    history.replaceState = function (...args) {
      const r = origReplace.apply(this, args);
      urlChanged();
      return r;
    };
    const onPop = () => done();
    // Back from another page (bfcache): the old bar must not still be showing.
    const onPageShow = () => {
      running = true;
      done();
    };

    window.addEventListener(START_EVENT, start);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("popstate", onPop);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener(START_EVENT, start);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("pageshow", onPageShow);
      history.pushState = origPush;
      history.replaceState = origReplace;
      clearInterval(trickle);
      clearTimeout(safety);
      clearTimeout(hide);
    };
  }, []);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
      <div
        ref={barRef}
        className="h-full origin-left bg-primary opacity-0 shadow-[0_0_10px_var(--color-primary),0_0_4px_var(--color-primary)]"
        style={{ transform: "scaleX(0)" }}
      />
    </div>
  );
}
