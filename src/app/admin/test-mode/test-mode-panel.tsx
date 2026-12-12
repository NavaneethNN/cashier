"use client";

import { useState } from "react";
import { FlaskConical, Power, Trash2 } from "lucide-react";
import { cn } from "cn";
import { clearTestData, setTestMode } from "@/actions/test-mode";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { formatDateTime } from "@/lib/dates";
import type { TestMode } from "@/lib/data/mode";

export function TestModePanel({ mode, summary }: { mode: TestMode; summary: { label: string; rows: number }[] }) {
  const toggle = useAction(setTestMode);
  const clear = useAction(clearTestData);
  const [confirm, setConfirm] = useState<"on" | "off" | "clear" | null>(null);
  const total = summary.reduce((a, b) => a + b.rows, 0);
  const on = mode.enabled;

  return (
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <section className={cn("rounded-2xl border bg-card p-5", on && "border-warning/60 bg-warning/5")} data-testid="test-mode-status">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <FlaskConical className={cn("size-8", on ? "text-warning" : "text-muted-foreground")} />
            <div>
              <p className="text-lg font-semibold">Test mode is {on ? "ON" : "off"}</p>
              <p className="text-sm text-muted-foreground">
                {mode.since ? `${on ? "Turned on" : "Turned off"} ${formatDateTime(mode.since)}${mode.byName ? ` by ${mode.byName}` : ""}` : "Never used yet"}
              </p>
            </div>
          </div>
          <Button
            size="lg"
            variant={on ? "outline" : "default"}
            disabled={toggle.pending}
            onClick={() => setConfirm(on ? "off" : "on")}
            data-testid="test-mode-toggle"
          >
            <Power /> {on ? "Turn off" : "Turn on"}
          </Button>
        </div>

        <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Every staff member can count <b className="text-foreground">any section</b> (Lobby, Gold, Lounge, Kitchen…) at any time: they choose it on their home page. Duty allocation and shift times do not limit them.</li>
          <li>Cash &amp; card can be declared at any time, whatever the roster says.</li>
          <li>The screens and steps are exactly the same as live: live counting, receipts and rejections, your Stock Reports, Vista sheets, Cash &amp; Card, corrections and locking.</li>
          <li>
            Everything entered while test mode is on is <b className="text-foreground">kept apart from real records</b>. While it is on, your reports show only
            test data; turn it off to see real data again.
          </li>
          <li>Staff, products, sections, shifts, the roster and duty sheets are shared: changes to them are real.</li>
          <li>Every page shows an orange TEST MODE bar while it is on.</li>
        </ul>
      </section>

      <section className="rounded-2xl border bg-card p-5" data-testid="test-data">
        <h2 className="font-semibold">Test data</h2>
        <dl className="mt-3 grid gap-1.5 text-sm">
          {summary.map((s) => (
            <div key={s.label} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{s.label}</dt>
              <dd className="font-medium tabular-nums">{s.rows}</dd>
            </div>
          ))}
        </dl>
        <Button
          variant="outline"
          className="mt-4 w-full text-destructive"
          disabled={total === 0 || clear.pending}
          onClick={() => setConfirm("clear")}
          data-testid="test-data-clear"
        >
          <Trash2 /> Delete all test data
        </Button>
        <p className="mt-2 text-xs text-muted-foreground">Deletes only what was entered in test mode. Real records are never touched.</p>
      </section>

      <ConfirmDialog
        open={confirm === "on"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Turn test mode on?"
        description="From now on, everything staff enter goes to test data and every section is open to everyone. Real counting and cash for today should be finished first."
        confirmLabel="Turn on"
        pending={toggle.pending}
        onConfirm={async () => {
          if (await toggle.run({ enabled: true })) setConfirm(null);
        }}
      />
      <ConfirmDialog
        open={confirm === "off"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Turn test mode off?"
        description="Live rules apply again and everything entered from now on is real. The test data stays until you delete it."
        confirmLabel="Turn off"
        pending={toggle.pending}
        onConfirm={async () => {
          if (await toggle.run({ enabled: false })) setConfirm(null);
        }}
      />
      <ConfirmDialog
        open={confirm === "clear"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Delete ${total} test record${total === 1 ? "" : "s"}?`}
        description="All counts, receipts, Vista uploads, cash & card and log entries made in test mode are deleted. Real records are not affected. This cannot be undone."
        confirmLabel="Delete test data"
        destructive
        pending={clear.pending}
        onConfirm={async () => {
          if (await clear.run()) setConfirm(null);
        }}
      />
    </div>
  );
}
