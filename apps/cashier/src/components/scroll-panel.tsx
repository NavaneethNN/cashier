"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";

/**
 * A box that scrolls on its own, sized to the space left on screen under the page's
 * sticky bar, so a long list scrolls inside it while the controls above stay put.
 * On a computer the page then fits the window; on a phone the list fills the screen under
 * the sticky bar. Whatever else sits in its card (the closest `data-scroll-frame`), such as a
 * title or a save bar, stays in view too; `reserve` is the gap kept around the card.
 */
export function ScrollPanel({
  children,
  className,
  reserve = 32,
  min = 280,
  testId,
}: {
  children: ReactNode;
  className?: string;
  reserve?: number;
  min?: number;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState<number | undefined>(undefined);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      if (!el.offsetParent) return; // hidden: measured when it shows
      const frame = el.closest<HTMLElement>("[data-scroll-frame]");
      const rect = el.getBoundingClientRect();
      // What sits in the card below the list, such as a save bar.
      const after = frame ? Math.max(0, frame.getBoundingClientRect().bottom - rect.bottom) : 0;
      if (window.innerWidth >= 1024) {
        // Computers: the whole page fits the window and only the list scrolls.
        const top = rect.top + window.scrollY;
        setMaxHeight(Math.max(min, Math.floor(window.innerHeight - top - after - reserve)));
        return;
      }
      // Phones: the list fills the screen under the sticky bar once the page title has scrolled away.
      const bar = document.querySelector<HTMLElement>("[data-sticky-bar]");
      const header = Math.max(
        0,
        ...[...document.querySelectorAll<HTMLElement>("[data-app-header]")].map((h) => (getComputedStyle(h).display === "none" ? 0 : h.offsetHeight)),
      );
      const before = frame ? Math.max(0, rect.top - frame.getBoundingClientRect().top) : 0;
      setMaxHeight(Math.max(min, Math.floor(window.innerHeight - header - (bar?.offsetHeight ?? 0) - before - after - reserve)));
    };
    update();
    const observer = new ResizeObserver(update);
    const bar = document.querySelector<HTMLElement>("[data-sticky-bar]");
    if (bar) observer.observe(bar);
    const frame = el.closest<HTMLElement>("[data-scroll-frame]");
    if (frame) observer.observe(frame);
    observer.observe(el);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [reserve, min]);
  return (
    <div ref={ref} data-testid={testId} style={{ maxHeight }} className={cn("relative overflow-y-auto overscroll-contain", className)}>
      {children}
    </div>
  );
}
