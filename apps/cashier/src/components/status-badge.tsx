import { CheckCircle2, CircleDashed, Clock, Lock } from "lucide-react"
import { cn } from "cn"
import { DAY_STATUS_LABEL, type DayStatus } from "@/lib/constants"

const STYLES: Record<DayStatus, string> = {
  PENDING: "border-border bg-muted text-muted-foreground",
  OPENING_COMPLETED: "border-warning/30 bg-warning/10 text-warning",
  COMPLETED: "border-primary/30 bg-primary/10 text-primary",
  CLOSED: "border-success/30 bg-success/10 text-success",
}

const ICONS = { PENDING: CircleDashed, OPENING_COMPLETED: Clock, COMPLETED: CheckCircle2, CLOSED: Lock }

export function StatusBadge({ status, className, label }: { status: DayStatus; className?: string; label?: string }) {
  const Icon = ICONS[status]
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap",
        STYLES[status],
        className
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {label ?? DAY_STATUS_LABEL[status]}
    </span>
  )
}

/** Small pill for a single step (opening or closing): done / not yet. */
export function StepPill({ done, label }: { done: boolean; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium",
        done ? "border-success/30 bg-success/10 text-success" : "border-border bg-muted text-muted-foreground"
      )}
    >
      {done ? <CheckCircle2 className="size-3.5" aria-hidden /> : <CircleDashed className="size-3.5" aria-hidden />}
      {label}
    </span>
  )
}
