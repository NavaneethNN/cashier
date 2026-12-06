import { Clapperboard } from "lucide-react"
import { cn } from "cn"

/** KG Cinemas wordmark. */
export function Brand({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground shadow-[0_0_24px_-6px] shadow-primary/60">
        <Clapperboard className="size-5" aria-hidden />
      </span>
      {!compact && (
        <span className="leading-tight">
          <span className="block text-sm font-semibold tracking-wide">KG CINEMAS</span>
          <span className="block text-[11px] text-muted-foreground">Stock Management</span>
        </span>
      )}
    </div>
  )
}
