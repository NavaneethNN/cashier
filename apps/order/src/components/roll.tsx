"use client";

import { useState } from "react";
import { cn } from "cn";

/** A number that rolls over to its new value: up for more, down for less (styles/motion.css, `.roll`). */
export function Roll({ value, text = String, className }: { value: number; text?: (n: number) => string; className?: string }) {
  const [shown, setShown] = useState<{ now: number; before: number | null }>({ now: value, before: null });
  if (shown.now !== value) setShown({ now: value, before: shown.now });
  const { now, before } = shown;
  return (
    <span className={cn("roll tabular-nums", className)} data-to={before === null ? undefined : now > before ? "more" : "less"}>
      {before !== null && (
        <span key={`before-${before}-${now}`} className="roll-out" aria-hidden onAnimationEnd={() => setShown((s) => ({ ...s, before: null }))}>
          {text(before)}
        </span>
      )}
      <span key={now} className="roll-in">
        {text(now)}
      </span>
    </span>
  );
}
