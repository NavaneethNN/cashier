import { Clock } from "lucide-react";
import { OutcomeBadge } from "@/components/cash";
import { formatRupees, reconcile } from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";

/** Above the list: the day's totals, how far it is, and who has not declared yet. */
export function DaySummary({ rows }: { rows: AdminCashRow[] }) {
  // Day summary from saved figures.
  const declared = rows.filter((r) => r.declaration);
  const totalCash = declared.reduce((s, r) => s + r.declaration!.cash, 0);
  const totalCard = declared.reduce((s, r) => s + r.declaration!.card, 0);
  const withVista = rows.filter((r) => r.recon?.expectedCash != null && r.recon.expectedCard != null);
  const vistaCash = withVista.reduce((s, r) => s + r.recon!.expectedCash!, 0);
  const vistaCard = withVista.reduce((s, r) => s + r.recon!.expectedCard!, 0);
  const compared = rows.filter((r) => r.declaration && r.recon?.expectedCash != null && r.recon.expectedCard != null);
  const results = compared.map((r) => reconcile(r.declaration!, { cash: r.recon!.expectedCash!, card: r.recon!.expectedCard! }));
  const net = results.reduce((s, x) => s + x.overall, 0);
  const shortBy = results.filter((x) => x.overallOutcome === "short");
  const excessBy = results.filter((x) => x.overallOutcome === "excess");
  const missing = rows.filter((r) => !r.declaration);
  const locked = rows.filter((r) => r.declaration?.status === "LOCKED").length;
  const pct = (n: number) => (rows.length ? `${(n / rows.length) * 100}%` : "0%");

  return (
    <>
      <section className="grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 xl:grid-cols-4" data-testid="cash-day-summary">
        <Stat label="Declared" value={formatRupees(totalCash + totalCard)} hint={`Cash ${formatRupees(totalCash)} · Card ${formatRupees(totalCard)}`} />
        <Stat label="Vista" value={formatRupees(vistaCash + vistaCard)} hint={`Cash ${formatRupees(vistaCash)} · Card ${formatRupees(vistaCard)}`} />
        <div className="bg-card p-4">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Net result</p>
          <div className="mt-1.5 flex min-h-8 items-center">
            {compared.length ? <OutcomeBadge diff={net} className="h-8 px-3 text-base" /> : <span className="text-lg text-muted-foreground">—</span>}
          </div>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            {compared.length
              ? `${shortBy.length} short (${formatRupees(Math.abs(shortBy.reduce((t, x) => t + x.overall, 0)))}) · ${excessBy.length} excess (${formatRupees(excessBy.reduce((t, x) => t + x.overall, 0))})`
              : "Nobody compared yet"}
          </p>
        </div>
        <div className="bg-card p-4">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Progress</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {declared.length}
            <span className="text-base font-normal text-muted-foreground"> / {rows.length} submitted</span>
          </p>
          <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className="bg-success" style={{ width: pct(locked) }} />
            <span className="bg-primary" style={{ width: pct(declared.length - locked) }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
            {locked} locked · {declared.length - locked} to review · {missing.length} waiting
          </p>
        </div>
      </section>

      {missing.length > 0 && (
        <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2.5 text-sm" data-testid="cash-missing">
          <Clock className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            <span className="font-medium text-warning">Waiting for {missing.length}:</span> {missing.map((r) => r.fullName).join(", ")}
          </span>
        </p>
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-card p-4">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground tabular-nums">{hint}</p>}
    </div>
  );
}
