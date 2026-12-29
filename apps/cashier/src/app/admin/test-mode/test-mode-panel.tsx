"use client";

import { useState } from "react";
import { FlaskConical, Power, Trash2 } from "lucide-react";
import { cn } from "cn";
import { clearTestData, setTestMode } from "@/actions/test-mode";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EditOnly } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { useAction } from "@/hooks/use-action";
import { formatDateTime } from "@kg/core/dates";
import type { TestMode } from "@kg/core/test-mode";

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
                {mode.since ? `${on ? "On since" : "Off since"} ${formatDateTime(mode.since)}${mode.byName ? ` · ${mode.byName}` : ""}` : "Not used"}
              </p>
            </div>
          </div>
          <EditOnly>
            <Button
              size="lg"
              variant={on ? "outline" : "default"}
              disabled={toggle.pending}
              onClick={() => setConfirm(on ? "off" : "on")}
              data-testid="test-mode-toggle"
            >
              <Power /> {on ? "Turn off" : "Turn on"}
            </Button>
          </EditOnly>
        </div>

        <dl className="mt-4 grid gap-1.5 text-sm">
          <div className="flex justify-between gap-3 border-b pb-1.5">
            <dt className="text-muted-foreground">Data</dt>
            <dd>Separate from live records</dd>
          </div>
          <div className="flex justify-between gap-3 border-b pb-1.5">
            <dt className="text-muted-foreground">Roster and shift windows</dt>
            <dd>Not enforced</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Staff, products, sections, shifts</dt>
            <dd>Shared with live</dd>
          </div>
        </dl>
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
        <EditOnly>
          <Button
            variant="outline"
            className="mt-4 w-full text-destructive"
            disabled={total === 0 || clear.pending}
            onClick={() => setConfirm("clear")}
            data-testid="test-data-clear"
          >
            <Trash2 /> Delete all test data
          </Button>
        </EditOnly>
        <p className="mt-2 text-xs text-muted-foreground">Deletes only what was entered in test mode. Real records are never touched.</p>
      </section>

      <ConfirmDialog
        open={confirm === "on"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Turn test mode on?"
        description="New entries are stored as test data until test mode is turned off."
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
        description="New entries are live again. Test data is kept until deleted."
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
        description="Live records are not affected. This cannot be undone."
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
