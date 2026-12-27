"use client";

import { CloudOff, Loader2, Pause } from "lucide-react";
import { cn } from "cn";
import type { LiveVersion } from "@kg/ui/hooks/use-live-version";
import { formatTime } from "@kg/core/dates";

/**
 * Whether a live page is keeping itself up to date (see useLiveVersion): Live (with the time
 * of the last change shown), Updating, Offline, or Paused after a long while unused (any
 * key, tap or pointer movement on the page resumes, so the button needs no handler of its own).
 */
export function LiveStatus({ live, className }: { live: LiveVersion; className?: string }) {
  const base = cn("inline-flex min-h-6 items-center gap-1.5 text-xs whitespace-nowrap", className);
  if (live.state === "offline") {
    return (
      <span role="status" className={cn(base, "font-medium text-warning")} data-testid="live-status" data-state="offline">
        <CloudOff className="size-3.5 shrink-0" aria-hidden /> Offline · updates when back online
      </span>
    );
  }
  if (live.state === "paused") {
    return (
      <button
        type="button"
        className={cn(base, "rounded-full border px-2 font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}
        title="Not checked for changes for a while. Tap to update now."
        data-testid="live-status"
        data-state="paused"
      >
        <Pause className="size-3 shrink-0" aria-hidden /> Updates paused · tap to resume
      </button>
    );
  }
  return (
    <span
      role="status"
      className={cn(base, "text-muted-foreground")}
      title="This page updates by itself, within a few seconds, when counts or the sheet change anywhere."
      data-testid="live-status"
      data-state={live.refreshing ? "updating" : "live"}
    >
      {live.refreshing ? (
        <Loader2 className="size-3 shrink-0 animate-spin text-primary" aria-hidden />
      ) : (
        <span className="relative flex size-2 shrink-0" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-success/60 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2 rounded-full bg-success" />
        </span>
      )}
      <span>
        {live.refreshing ? "Updating…" : "Live"}
        {!live.refreshing && live.updatedAt && <> · updated {formatTime(live.updatedAt)}</>}
      </span>
    </span>
  );
}
