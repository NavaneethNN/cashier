import type { ReactNode } from "react";
import { BarChart3, CheckCircle2, CircleAlert, CircleDashed, Clock, Download, PackageCheck, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { getPeriodSheets, type LocationSheet, type PeriodSheet } from "@/lib/data/vista";
import { formatQuantity } from "@/lib/quantity";
import { toQuery } from "@/lib/search-params";
import { PERIOD_SLUGS } from "@/lib/vista-period";
import { MovementChart, StockSummaryTiles, VarianceChart } from "./stock-charts";
import { VistaUpload } from "./vista-upload";

/**
 * The day's three Stock Closing Sheets: Morning shift, Evening shift and Full day.
 * For each, upload Vista's Cost of Sales Report for Gold and for Lobby + Lounge (for
 * the period's hours); they are added together and compared with the Gold + Lobby +
 * Lounge closing counts of the shift, and the sheet downloads with its formulas.
 */
export async function VistaSheets({ date }: { date: string }) {
  const periods = await getPeriodSheets(date);
  return (
    <div className="grid gap-4 xl:grid-cols-3" data-testid="vista-sheets">
      {periods.map((p) => (
        <PeriodCard key={p.period.key} date={date} data={p} />
      ))}
    </div>
  );
}

function PeriodCard({ date, data }: { date: string; data: PeriodSheet }) {
  const { period, sheet, uploads, vistaReady, rows } = data;
  const key = period.key;
  const href = `/api/admin/vista${toQuery({ date, period: key })}`;
  const canDownload = vistaReady || sheet.counted.length > 0;
  const complete = vistaReady && sheet.ready;
  const variance = rows
    .filter((r) => r.variance !== null)
    .map((r) => ({ name: r.name, variance: r.variance! }));
  const counted = data.sections.filter((s) => PERIOD_SLUGS.includes(s.slug));

  return (
    <article
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-2xl border bg-card p-4",
        key === "day" && "border-primary/40",
      )}
      data-testid={`vista-${key}`}
    >
      <header>
        <h3 className="text-base font-semibold">{period.title}</h3>
        <p className="text-xs text-muted-foreground">
          Vista report {period.hours}
          {key === "day" ? " · against the evening closing" : ""}
        </p>
      </header>

      <Step n={1} title="Staff entries" done={sheet.ready}>
        <div className="space-y-2">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              Closing count{key === "day" ? " (evening)" : ""} → Physical Closing
            </p>
            <div className="flex flex-wrap gap-1.5">
              {counted.map((s) => {
                const done = s.status === "COMPLETED" || s.status === "CLOSED";
                return (
                  <Chip
                    key={s.slug}
                    done={done}
                    icon={done ? CheckCircle2 : s.status === "OPENING_COMPLETED" ? Clock : CircleDashed}
                  >
                    {s.name}
                  </Chip>
                );
              })}
            </div>
          </div>
          <div data-testid={`receipts-${key}`}>
            <p className="mb-1 text-xs text-muted-foreground">
              Receipt & Rejection{key === "day" ? " (both shifts)" : ""} → checked against Vista
            </p>
            <div className="flex flex-wrap gap-1.5">
              {data.receipts.map((r) => (
                <Chip key={r.slug} done={r.products > 0} icon={r.products > 0 ? PackageCheck : CircleDashed}>
                  {r.name}
                  <span className="font-normal opacity-80">
                    {r.products > 0 ? ` · ${r.products}` : " · none"}
                  </span>
                </Chip>
              ))}
            </div>
          </div>
        </div>
        {sheet.ready && sheet.notClosed.length > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            Not closed yet: staff can still edit {sheet.notClosed.join(", ")}.
          </p>
        )}
      </Step>

      <Step n={2} title="Vista reports" done={vistaReady}>
        <div className="grid gap-2">
          <VistaUpload date={date} period={key} sheet="gold" label="Gold" uploaded={Boolean(uploads.gold)} />
          <VistaUpload
            date={date}
            period={key}
            sheet="lobby-lounge"
            label="Lobby + Lounge"
            uploaded={Boolean(uploads["lobby-lounge"])}
          />
        </div>
      </Step>

      <Step n={3} title="Checks" done={data.locations.some((l) => l.upload)}>
        <div className="space-y-2">
          {data.locations.map((loc) => (
            <LocationChecks key={loc.key} period={key} loc={loc} />
          ))}
        </div>
      </Step>

      <Step n={4} title="Overall result" done={complete}>
        {complete ? (
          <div className="space-y-3" data-testid={`vista-result-${key}`}>
            <StockSummaryTiles rows={rows} />
            <VarianceChart items={variance} testId={`vista-variance-${key}`} />
            <details>
              <summary className="cursor-pointer text-xs font-medium text-primary">
                <BarChart3 className="mr-1 inline size-3.5" />
                Stock movement (Opening → Sales → Closing)
              </summary>
              <div className="mt-2">
                <MovementChart rows={rows} />
              </div>
            </details>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Shortage and excess show here once the counts and both Vista reports are in.
          </p>
        )}
      </Step>

      <div className="mt-auto space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Download Stock Closing Sheet</p>
        <div className="grid grid-cols-3 gap-2">
          {data.locations.map((loc) => (
            <DownloadButton
              key={loc.key}
              href={`/api/admin/vista${toQuery({ date, period: key, sheet: loc.key })}`}
              enabled={Boolean(loc.upload) || loc.sheet.counted.length > 0}
              primary={false}
              testId={`vista-download-${key}-${loc.key}`}
            >
              {loc.title}
            </DownloadButton>
          ))}
          <DownloadButton href={href} enabled={canDownload} primary={complete} testId={`vista-download-${key}`}>
            Overall
          </DownloadButton>
        </div>
      </div>
    </article>
  );
}

function Step({
  n,
  title,
  done,
  children,
}: {
  n: number;
  title: string;
  done: boolean;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <p className="flex items-center gap-2 text-sm font-medium">
        <span
          className={cn(
            "flex size-5 items-center justify-center rounded-full text-[11px] font-semibold",
            done ? "bg-success/15 text-success" : "bg-muted text-muted-foreground",
          )}
          aria-hidden
        >
          {done ? <CheckCircle2 className="size-3.5" /> : n}
        </span>
        {title}
      </p>
      <div className="pl-7">{children}</div>
    </section>
  );
}

function Chip({ done, icon: Icon, children }: { done: boolean; icon: LucideIcon; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium",
        done ? "border-success/30 bg-success/10 text-success" : "border-border bg-muted text-muted-foreground",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {children}
    </span>
  );
}

function DownloadButton({
  href,
  enabled,
  primary,
  testId,
  children,
}: {
  href: string;
  enabled: boolean;
  primary: boolean;
  testId: string;
  children: ReactNode;
}) {
  const className = buttonVariants({
    variant: primary ? "default" : "outline",
    className: cn("w-full", !enabled && "pointer-events-none opacity-50"),
  });
  return enabled ? (
    <a href={href} className={className} data-testid={testId}>
      <Download /> {children}
    </a>
  ) : (
    <span className={className} aria-disabled>
      <Download /> {children}
    </span>
  );
}

const q = (n: number) => formatQuantity(n);

/** One location's report checks: the closing guide's flags, and staff Receipt & Rejection vs Vista. */
function LocationChecks({ period, loc }: { period: string; loc: LocationSheet }) {
  if (!loc.upload)
    return (
      <p className="text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{loc.title}:</span> Vista report not uploaded.
      </p>
    );
  const filled = loc.rows.filter((r) => r.inReport).length;
  const flagged = loc.rows.filter((r) => r.flags.length > 0);
  const diffs = loc.receiptDiffs;
  return (
    <div className="rounded-lg border p-2 text-xs" data-testid={`vista-checks-${period}-${loc.key}`}>
      <p>
        <span className="font-medium">{loc.title}:</span> Filled {filled} · Missing {loc.rows.length - filled} · Warnings{" "}
        {flagged.length}
      </p>
      {flagged.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-warning">
          {flagged.map((r) => (
            <li key={r.name} className="flex items-start gap-1">
              <CircleAlert className="mt-0.5 size-3 shrink-0" /> {r.name}: {r.flags.join("; ")}
            </li>
          ))}
        </ul>
      )}
      {loc.receiptsEntered === 0 ? (
        <p className="mt-1 text-muted-foreground">Receipt & Rejection: none entered by staff.</p>
      ) : diffs.length === 0 ? (
        <p className="mt-1 flex items-center gap-1 text-success">
          <CheckCircle2 className="size-3" /> Receipt & Rejection match Vista.
        </p>
      ) : (
        <details className="mt-1" data-testid={`receipt-diffs-${period}-${loc.key}`}>
          <summary className="cursor-pointer font-medium text-destructive">
            Receipt & Rejection differ from Vista: {diffs.length} product{diffs.length === 1 ? "" : "s"}
          </summary>
          <table className="mt-1 w-full">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-0.5 text-left font-medium">Product</th>
                <th className="py-0.5 text-right font-medium">Receipt staff / Vista</th>
                <th className="py-0.5 text-right font-medium">Rejection staff / Vista</th>
              </tr>
            </thead>
            <tbody>
              {diffs.map((d) => (
                <tr key={d.name}>
                  <td className="py-0.5">{d.name}</td>
                  <td className={cn("py-0.5 text-right tabular-nums", d.staffReceipt !== d.vistaReceived && "text-destructive")}>
                    {q(d.staffReceipt)} / {q(d.vistaReceived)}
                  </td>
                  <td className={cn("py-0.5 text-right tabular-nums", d.staffRejection !== d.vistaWastage && "text-destructive")}>
                    {q(d.staffRejection)} / {q(d.vistaWastage)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
