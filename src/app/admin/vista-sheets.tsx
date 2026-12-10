import { BarChart3, CircleAlert, Download, FileSpreadsheet, Scale } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { getOverall, getStockSheets } from "@/lib/data/vista";
import { formatDate, formatDateTime } from "@/lib/dates";
import { toQuery } from "@/lib/search-params";
import { UPLOAD_SHEETS } from "@/lib/vista-sheet";
import { MovementChart, StockSummaryTiles, VarianceChart } from "./stock-charts";
import { VistaUpload } from "./vista-upload";

/**
 * The Stock Closing Sheet panel for one business date: upload Vista's Cost of Sales
 * Report for Gold and for Lobby + Lounge; the site takes each product's Opening,
 * Received, Sales and Vista Closing from it, adds the staff physical closing, and the
 * Stock Closing Sheet downloads. Shown as charts too, with the overall closing
 * (Gold + Lobby + Lounge together) once everything is in.
 */
export async function VistaSheets({ date }: { date: string }) {
  const [stockSheets, overall] = await Promise.all([
    getStockSheets(date, [...UPLOAD_SHEETS]),
    getOverall(date),
  ]);

  return (
    <section
      className="rounded-2xl border bg-card p-4"
      data-testid="vista-sheets"
    >
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <FileSpreadsheet className="size-4 text-primary" /> Stock Closing
        Sheet
        <span className="font-normal text-muted-foreground">
          · {formatDate(date)}
        </span>
      </h2>
      <p className="text-sm text-muted-foreground">
        Upload Vista&apos;s Cost of Sales Report (.xls) for each location.
        Opening, Received, Sales and Vista Closing are taken from it for the
        sheet&apos;s products, Physical Closing from the staff closing counts
        (Lobby + Lounge added together), and the sheet downloads with its Total
        and Variance formulas.
      </p>

      <ul className="mt-4 divide-y rounded-xl border">
        {stockSheets.map(({ sheet, upload, rows }) => {
          const href = `/api/admin/vista${toQuery({ date, sheet: sheet.key })}`;
          const canDownload = Boolean(upload) || sheet.ready;
          const variance = rows
            .filter((r) => r.variance !== null)
            .map((r) => ({ name: r.name, variance: r.variance! }));
          return (
            <li
              key={sheet.key}
              className="space-y-3 p-3"
              data-testid={`vista-${sheet.key}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-medium">{sheet.title}</p>
                  {sheet.ready ? (
                    <p className="text-xs text-muted-foreground">
                      Closing submitted by {sheet.staffNames.join(", ") || "—"}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Physical closing pending: {sheet.waitingFor.join(", ")}
                    </p>
                  )}
                  {sheet.ready && sheet.notClosed.length > 0 && (
                    <p className="text-xs text-primary">
                      Not closed yet ({sheet.notClosed.join(", ")}): staff may
                      still edit the count.
                    </p>
                  )}
                  {upload ? (
                    <p
                      className="text-xs text-success"
                      data-testid={`vista-uploaded-${sheet.key}`}
                    >
                      Vista report uploaded: {upload.fileName} ·{" "}
                      {formatDateTime(upload.uploadedAt)}
                      {upload.uploadedBy && ` · ${upload.uploadedBy}`}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Vista report not uploaded yet.
                    </p>
                  )}
                </div>
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:max-w-md sm:items-end">
                  <VistaUpload
                    date={date}
                    sheet={sheet.key as (typeof UPLOAD_SHEETS)[number]}
                    downloadHref={href}
                  />
                  {canDownload ? (
                    <a
                      href={href}
                      className={buttonVariants({ variant: "outline", className: "w-full sm:w-auto" })}
                      data-testid={`vista-download-${sheet.key}`}
                    >
                      <Download /> Download Stock Closing Sheet
                    </a>
                  ) : null}
                </div>
              </div>
              {upload && (
                <div className="space-y-3 rounded-xl border bg-muted/20 p-3" data-testid={`vista-charts-${sheet.key}`}>
                  <p className="flex items-center gap-1.5 text-sm font-medium">
                    <BarChart3 className="size-4 text-primary" /> {sheet.title}: Physical vs Vista
                  </p>
                  {sheet.ready ? (
                    <>
                      <StockSummaryTiles rows={rows} />
                      <VarianceChart items={variance} testId={`vista-variance-${sheet.key}`} />
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      The variance shows once the closing count is submitted.
                    </p>
                  )}
                  <details className="group">
                    <summary className="cursor-pointer text-xs font-medium text-primary">
                      Stock movement (Opening → Sales → Closing)
                    </summary>
                    <div className="mt-2">
                      <MovementChart rows={rows} />
                    </div>
                  </details>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div
        className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-3"
        data-testid="vista-overall"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex items-center gap-2 font-medium">
              <Scale className="size-4 text-primary" /> Overall closing (Gold +
              Lobby + Lounge)
            </p>
            <p className="text-xs text-muted-foreground">
              A shortage in one location may be covered by an excess in another:
              this adds the three closing counts and both Vista reports, and
              shows each product&apos;s overall shortage or excess.
            </p>
            {overall.ready ? (
              <p className="text-sm" data-testid="vista-overall-summary">
                <span
                  className={
                    overall.summary.shortage
                      ? "font-medium text-destructive"
                      : "font-medium text-success"
                  }
                >
                  {overall.summary.shortage} shortage
                  {overall.summary.shortage === 1 ? "" : "s"}
                </span>
                {" · "}
                {overall.summary.excess} excess · {overall.summary.ok} OK
                {overall.summary.notCounted > 0 &&
                  ` · ${overall.summary.notCounted} not counted`}
                {overall.summary.covered > 0 &&
                  ` · ${overall.summary.covered} covered by another location`}
              </p>
            ) : (
              <ul className="space-y-0.5 text-xs text-muted-foreground">
                {overall.missing.map((m) => (
                  <li key={m} className="flex items-start gap-1">
                    <CircleAlert className="mt-0.5 size-3 shrink-0" /> {m}
                  </li>
                ))}
              </ul>
            )}
            {overall.ready && overall.notClosed.length > 0 && (
              <p className="text-xs text-primary">
                Not closed yet ({overall.notClosed.join(", ")}): uses the counts
                as they are now.
              </p>
            )}
          </div>
          {overall.ready ? (
            <a
              href={`/api/admin/vista/overall${toQuery({ date })}`}
              className={buttonVariants({ size: "lg" })}
            >
              <Download /> Download overall closing
            </a>
          ) : (
            <span
              className={buttonVariants({
                size: "lg",
                variant: "outline",
                className: "pointer-events-none opacity-50",
              })}
              aria-disabled
            >
              <Download /> Download overall closing
            </span>
          )}
        </div>
        {overall.ready && (
          <div className="mt-3">
            <VarianceChart
              items={overall.rows
                .filter((r) => r.difference !== null)
                .map((r) => ({ name: r.name, variance: r.difference!, note: r.remarks || undefined }))}
              testId="vista-overall-chart"
            />
          </div>
        )}
      </div>
    </section>
  );
}
