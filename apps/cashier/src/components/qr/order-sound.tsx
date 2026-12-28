"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { Button } from "@kg/ui/button";
import { useChime } from "./use-chime";

const REPEAT_MS = 8_000;

/**
 * Rings every few seconds while orders wait to be accepted (`waiting`), with the tab's title
 * flashing, and once when one can be delivered because the other sections are done (`ready`). Browsers play sound only after a tap on the page, so
 * until then a bar over the page asks for one.
 */
export function OrderSound({ waiting, ready }: { waiting: string[]; ready: string[] }) {
  const { on, setOn, unlocked, ring } = useChime();
  const known = useRef<Set<string> | null>(null);
  // Give a browser that already allows sound the time to say so.
  const [asked, setAsked] = useState(false);
  // Prefixed, so an order that was new here and is now ready rings again.
  const joined = [...waiting.map((k) => `n:${k}`), ...ready.map((k) => `r:${k}`)].join(" ");
  const count = waiting.length;
  const repeat = count > 0;

  useEffect(() => {
    const ask = setTimeout(() => setAsked(true), 800);
    return () => clearTimeout(ask);
  }, []);

  useEffect(() => {
    const now = joined ? joined.split(" ") : [];
    const fresh = known.current !== null && now.some((k) => !known.current!.has(k));
    known.current = new Set(now);
    if (!on || !unlocked || now.length === 0) return;
    if (fresh || repeat) ring();
    if (!repeat) return;
    const timer = setInterval(ring, REPEAT_MS);
    return () => clearInterval(timer);
  }, [joined, on, unlocked, repeat, ring]);

  useEffect(() => {
    if (count === 0) return;
    const title = document.title;
    let flip = false;
    const timer = setInterval(() => {
      flip = !flip;
      document.title = flip ? `(${count}) NEW ORDER` : title;
    }, 1000);
    return () => {
      clearInterval(timer);
      document.title = title;
    };
  }, [count]);

  return (
    <>
      <Button
        size="lg"
        variant="outline"
        className={on ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-red-300 bg-red-50 text-red-700"}
        aria-pressed={on}
        aria-label={on ? "Sound on" : "Sound off"}
        onClick={() => setOn(!on)}
        data-testid="qr-sound"
      >
        {on ? <Bell /> : <BellOff />} <span className="hidden sm:inline">{on ? "Sound on" : "Sound off"}</span>
      </Button>
      {/* Floats, so it goes with the first tap without moving the buttons under the finger. */}
      {on && asked && !unlocked && (
        <button
          type="button"
          className="fixed inset-x-3 bottom-[calc(var(--work-bar)+0.75rem)] z-40 mx-auto flex max-w-xl items-center justify-center gap-2 rounded-lg border-2 border-amber-400 bg-amber-100 px-4 py-4 text-lg font-bold text-amber-900 shadow-xl"
          data-testid="qr-sound-ask"
        >
          <Bell className="size-6" /> Tap here to turn on the new-order sound
        </button>
      )}
    </>
  );
}
