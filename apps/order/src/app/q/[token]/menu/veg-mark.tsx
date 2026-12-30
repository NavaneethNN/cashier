"use client";

import { cn } from "cn";

export function VegMark({ veg, className }: { veg: boolean; className?: string }) {
  return (
    // The usual veg (dot) and non-veg (triangle) marks, on the dark page instead of a white square.
    <span
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-background",
        veg ? "border-green-500" : "border-red-500",
        className,
      )}
      role="img"
      aria-label={veg ? "Veg" : "Non-veg"}
    >
      {veg ? (
        <span className="size-2 rounded-full bg-green-500" />
      ) : (
        <span className="size-0 border-x-[4.5px] border-b-[7.5px] border-x-transparent border-b-red-500" />
      )}
    </span>
  );
}
