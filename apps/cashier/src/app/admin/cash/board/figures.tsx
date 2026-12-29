import { Check, Loader2, X } from "lucide-react";
import { cn } from "cn";
import { OutcomeBadge } from "@/components/cash";
import { formatRupees } from "@kg/core/cash";
import type { SaveState } from "./vista";

export function Amount({ value, testId }: { value: number | null; testId: string }) {
  return (
    <span className="whitespace-nowrap text-right text-[13px] font-medium tabular-nums sm:text-sm @min-[70rem]:text-base" data-testid={testId}>
      {value === null ? <span className="text-muted-foreground">—</span> : formatRupees(value)}
    </span>
  );
}

export function Diff({ diff, testId }: { diff: number | null; testId: string }) {
  return (
    <div className="text-right" data-testid={testId}>
      {diff === null ? <span className="text-muted-foreground">—</span> : <OutcomeBadge diff={diff} />}
    </div>
  );
}

export function SaveBadge({ state }: { state?: SaveState }) {
  if (!state) return <span />;
  const map = {
    saving: { icon: <Loader2 className="size-3.5 animate-spin" />, text: "Saving…", cls: "text-muted-foreground" },
    saved: { icon: <Check className="size-3.5" />, text: "Saved", cls: "text-success" },
    error: { icon: <X className="size-3.5" />, text: "Not saved", cls: "text-destructive" },
    invalid: { icon: <X className="size-3.5" />, text: "Check amount", cls: "text-destructive" },
  }[state];
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", map.cls)} aria-live="polite" data-testid="vista-save-state">
      {map.icon}
      {map.text}
    </span>
  );
}
