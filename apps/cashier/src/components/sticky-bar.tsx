"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";

/**
 * A toolbar that stays in view while the page scrolls, just under the app's own sticky
 * header (the phone header in the admin area, the store header), whatever its height.
 * It runs edge to edge across the page's padding so rows don't show through at the sides.
 */
export function StickyBar({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  const [top, setTop] = useState(0);
  useEffect(() => {
    const headers = [...document.querySelectorAll<HTMLElement>("[data-app-header]")];
    if (headers.length === 0) return;
    const update = () => setTop(Math.max(0, ...headers.map((h) => (getComputedStyle(h).display === "none" ? 0 : h.offsetHeight))));
    update();
    const observer = new ResizeObserver(update);
    headers.forEach((h) => observer.observe(h));
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);
  return (
    <div
      style={{ top }}
      data-sticky-bar
      data-testid={testId}
      className={cn(
        "sticky z-20 -mx-4 border-b bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8",
        className,
      )}
    >
      {children}
    </div>
  );
}
