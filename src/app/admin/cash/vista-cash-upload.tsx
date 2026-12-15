"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { OutcomeBadge } from "@/components/cash";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatRupees, reconcile } from "@/lib/cash";
import type { VistaCashAction, VistaCashLine, VistaCashPlan } from "@/lib/vista-cash";

const STATUS: Record<VistaCashAction, { label: string; done?: string; tone: "fill" | "ok" | "warn" | "muted" }> = {
  fill: { label: "Will fill", done: "Filled", tone: "fill" },
  unchanged: { label: "Up to date", tone: "ok" },
  locked: { label: "Locked", tone: "ok" },
  "locked-differs": { label: "Locked · Vista differs", tone: "warn" },
  pending: { label: "Request pending", tone: "warn" },
  "week-off": { label: "Week off", tone: "warn" },
  negative: { label: "Negative amount · enter by hand", tone: "warn" },
  inactive: { label: "Account disabled", tone: "warn" },
  nothing: { label: "No cash or card", tone: "muted" },
  "no-staff": { label: "No matching Staff ID", tone: "muted" },
};
const ORDER: VistaCashAction[] = ["fill", "locked-differs", "pending", "negative", "week-off", "inactive", "unchanged", "locked", "nothing", "no-staff"];
const TONE = {
  fill: "bg-primary/10 text-primary border-primary/30",
  ok: "bg-success/10 text-success border-success/30",
  warn: "bg-warning/10 text-warning border-warning/40",
  muted: "bg-muted text-muted-foreground border-transparent",
};

/**
 * Upload Vista's Cashier Shift Summary for the day: shows who matches (Staff ID =
 * Vista user number) and what changes, then fills the Vista cash and card figures.
 */
export function VistaCashUpload({ date, replace = false }: { date: string; replace?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<VistaCashPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(f: File, apply: boolean) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("date", date);
      body.set("file", f);
      if (apply) body.set("apply", "1");
      const res = await fetch("/api/admin/cash/vista", { method: "POST", body });
      const data = (await res.json().catch(() => ({ error: "The server could not read this file." }))) as VistaCashPlan | { error: string };
      if (!res.ok || "error" in data) {
        const message = "error" in data ? data.error : "The server could not read this file.";
        if (apply) toast.error(message);
        else setError(message);
        return;
      }
      setPlan(data);
      if (apply) {
        toast.success(
          `Vista report saved${data.applied ? ` · figures filled for ${data.applied} ${data.applied === 1 ? "person" : "people"}` : ""}`,
        );
        router.refresh();
      }
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const close = () => {
    setPlan(null);
    setFile(null);
  };
  const toFill = plan?.lines.filter((l) => l.action === "fill").length ?? 0;
  const declaring = plan?.lines.filter((l) => l.staff && (l.cash !== 0 || l.card !== 0)).length ?? 0;
  const done = plan?.applied !== undefined;

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept=".xls,.xlsx,.xlsm,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        data-testid="vista-cash-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            setFile(f);
            void send(f, false);
          }
        }}
        disabled={busy}
      />
      <Button size="lg" variant={replace ? "outline" : "default"} onClick={() => input.current?.click()} disabled={busy} data-testid="vista-cash-upload">
        {busy && !plan ? <Loader2 className="animate-spin" /> : <Upload />} {replace ? "Replace report" : "Upload Vista shift summary"}
      </Button>
      {error && (
        <p className="flex max-w-md items-start gap-1.5 text-sm text-destructive" role="alert" data-testid="vista-cash-error">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
        </p>
      )}

      <Dialog open={plan !== null} onOpenChange={(open) => !open && !busy && close()}>
        <DialogContent className="max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Vista shift summary</DialogTitle>
            <DialogDescription>
              {plan?.period} · {plan?.fileName} · total {formatRupees(plan?.total ?? 0)}
            </DialogDescription>
          </DialogHeader>
          {plan && (
            <div className="space-y-3 overflow-y-auto" data-testid="vista-cash-plan">
              <ul className="divide-y rounded-lg border sm:hidden">
                {sorted(plan.lines).map((l) => (
                  <Item key={l.vistaId} line={l} done={done} />
                ))}
              </ul>
              <div className="hidden overflow-x-auto rounded-lg border sm:block">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Vista user</th>
                      <th className="px-3 py-2 text-left font-medium">Staff</th>
                      <th className="px-3 py-2 text-right font-medium">Cash</th>
                      <th className="px-3 py-2 text-right font-medium">Card</th>
                      <th className="px-3 py-2 text-right font-medium">Result</th>
                      <th className="px-3 py-2 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {sorted(plan.lines).map((l) => (
                      <Line key={l.vistaId} line={l} done={done} />
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-testid="vista-cash-declaring">
                Once saved, only the <b>{declaring}</b> {declaring === 1 ? "person" : "people"} with cash or card in this report must declare.
                Everyone else is told they need not.
              </p>
              {plan.notInReport.length > 0 && (
                <p className="text-sm" data-testid="vista-cash-missing">
                  <span className="font-medium">On duty but not in the report (need not declare):</span>{" "}
                  {plan.notInReport.map((p) => `${p.fullName} (${p.username})`).join(", ")}
                </p>
              )}
              {plan.otherUsers > 0 && (
                <p className="text-xs text-muted-foreground">
                  {plan.otherUsers} voucher, aggregator and online {plan.otherUsers === 1 ? "user" : "users"} not included. Card = Credit Card + PAYTMEDCWL.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            {done ? (
              <Button onClick={close} data-testid="vista-cash-done">
                Done
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={close} disabled={busy}>
                  Cancel
                </Button>
                <Button onClick={() => file && void send(file, true)} disabled={busy} data-testid="vista-cash-apply">
                  {busy && <Loader2 className="animate-spin" />}
                  {toFill ? `Save & fill ${toFill} ${toFill === 1 ? "person" : "people"}` : "Save report"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const sorted = (lines: VistaCashLine[]) =>
  [...lines].sort((a, b) => ORDER.indexOf(a.action) - ORDER.indexOf(b.action) || a.vistaName.localeCompare(b.vistaName));

const resultOf = (l: VistaCashLine) =>
  l.declared && l.staff && l.action !== "negative" ? reconcile(l.declared, { cash: l.cash, card: l.card }).overall : null;

function Status({ line: l, done }: { line: VistaCashLine; done: boolean }) {
  const s = STATUS[l.action];
  return <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONE[s.tone])}>{done && s.done ? s.done : s.label}</span>;
}

const cardSplit = (l: VistaCashLine) =>
  l.paytm > 0 ? (l.creditCard > 0 ? `CC ${formatRupees(l.creditCard)} + Paytm ${formatRupees(l.paytm)}` : "Paytm") : null;

/** Phone layout: one card per Vista user. */
function Item({ line: l, done }: { line: VistaCashLine; done: boolean }) {
  const result = resultOf(l);
  const split = cardSplit(l);
  return (
    <li className={cn("space-y-1.5 p-3 text-sm", STATUS[l.action].tone === "muted" && "text-muted-foreground")} data-testid={`vista-cash-item-${l.vistaId}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0">
          <span className="font-medium">{l.vistaName}</span> <span className="text-xs text-muted-foreground tabular-nums">{l.vistaId}</span>
          {l.staff && <span className="block text-xs text-muted-foreground">Staff: {l.staff.fullName}</span>}
        </p>
        <Status line={l} done={done} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 tabular-nums">
        <span>
          Cash {formatRupees(l.cash)} · Card {formatRupees(l.card)}
          {split && <span className="block text-xs text-muted-foreground">{split}</span>}
        </span>
        {result !== null && <OutcomeBadge diff={result} />}
      </div>
    </li>
  );
}

function Line({ line: l, done }: { line: VistaCashLine; done: boolean }) {
  const result = resultOf(l);
  const split = cardSplit(l);
  const changed = l.action === "fill" && l.previous && (l.previous.cash !== null || l.previous.card !== null);
  return (
    <tr className={cn(STATUS[l.action].tone === "muted" && "text-muted-foreground")} data-testid={`vista-cash-line-${l.vistaId}`} data-action={l.action}>
      <td className="px-3 py-2">
        <span className="font-medium">{l.vistaName}</span> <span className="text-xs text-muted-foreground tabular-nums">{l.vistaId}</span>
      </td>
      <td className="px-3 py-2">{l.staff?.fullName ?? "—"}</td>
      <td className="px-3 py-2 text-right tabular-nums">
        {formatRupees(l.cash)}
        {changed && <span className="block text-xs text-muted-foreground">was {l.previous!.cash === null ? "—" : formatRupees(l.previous!.cash)}</span>}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">
        {formatRupees(l.card)}
        {split && <span className="block text-xs whitespace-nowrap text-muted-foreground">{split}</span>}
        {changed && <span className="block text-xs text-muted-foreground">was {l.previous!.card === null ? "—" : formatRupees(l.previous!.card)}</span>}
      </td>
      <td className="px-3 py-2 text-right">{result === null ? <span className="text-xs text-muted-foreground">{l.staff ? "Not submitted" : ""}</span> : <OutcomeBadge diff={result} />}</td>
      <td className="px-3 py-2">
        <Status line={l} done={done} />
      </td>
    </tr>
  );
}
