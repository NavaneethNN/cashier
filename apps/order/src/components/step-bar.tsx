import { cn } from "cn";

/** One part of the bar for each step of an order: gold up to where it is. Nothing in it moves during the film. */
export function StepBar({ steps, at, className }: { steps: number; at: number; className?: string }) {
  return (
    <div className={cn("flex gap-1.5", className)} aria-hidden>
      {Array.from({ length: steps }, (_, i) => (
        <span key={i} className={cn("h-1.5 flex-1 rounded-full", i <= at ? "gold" : "bg-white/10")} />
      ))}
    </div>
  );
}
