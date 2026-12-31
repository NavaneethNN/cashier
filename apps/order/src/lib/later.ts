"use client";

import { useEffect, useState } from "react";

/*
 * Parts of a page that open only on a tap (the checkout, the sheets, the search) come in their own files, fetched once
 * the page works, so a phone on weak data can see and use the menu sooner. They are fetched straight after, while the
 * guest is still reading, so a tap opens them as quickly as before.
 */

/** Runs `fn` when the browser has nothing else to do, after the page has loaded. */
export function whenIdle(fn: () => void): () => void {
  let handle: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const idle = () => {
    if ("requestIdleCallback" in window) handle = window.requestIdleCallback(fn, { timeout: 3000 });
    else timer = setTimeout(fn, 200);
  };
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
  return () => {
    window.removeEventListener("load", idle);
    if (handle !== undefined) window.cancelIdleCallback(handle);
    clearTimeout(timer);
  };
}

/**
 * A dialog that arrived after the page: true from its second frame. One asked to open before it arrived opens then,
 * so it slides in as it always does instead of appearing already open.
 */
export function useArrived(): boolean {
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setArrived(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return arrived;
}
