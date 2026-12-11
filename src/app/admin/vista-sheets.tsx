import type { ReactNode } from "react";
import { BarChart3, CheckCircle2, CircleDashed, Clock, Download } from "lucide-react";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { getPeriodSheets, type PeriodSheet } from "@/lib/data/vista";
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
  const canDownload = vistaReady || sheet.ready;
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

      <Step n={1} title="Closing count" done={sheet.ready}>
        <div className="flex flex-wrap gap-1.5">
          {counted.map((s) => {
            const done = s.status === "COMPLETED" || s.status === "CLOSED";
            return (
              <span
                key={s.slug}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium",
                  done
                    ? "border-success/30 bg-success/10 text-success"
                    : "border-border bg-muted text-muted-foreground",
                )}
              >
                {done ? (
                  <CheckCircle2 className="size-3.5" aria-hidden />
                ) : s.status === "OPENING_COMPLETED" ? (
                  <Clock className="size-3.5" aria-hidden />
                ) : (
                  <CircleDashed className="size-3.5" aria-hidden />
                )}
                {s.name}
              </span>
            );
          })}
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

      <Step n={3} title="Result" done={complete}>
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

      <div className="mt-auto">
        {canDownload ? (
          <a
            href={href}
            className={buttonVariants({
              variant: complete ? "default" : "outline",
              className: "w-full",
            })}
            data-testid={`vista-download-${key}`}
          >
            <Download /> Download Stock Closing Sheet
          </a>
        ) : (
          <span
            className={buttonVariants({
              variant: "outline",
              className: "pointer-events-none w-full opacity-50",
            })}
            aria-disabled
          >
            <Download /> Download Stock Closing Sheet
          </span>
        )}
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
