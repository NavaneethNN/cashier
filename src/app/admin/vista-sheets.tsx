import { CircleAlert, Download, FileSpreadsheet, Scale } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { getOverall, getVistaSheets, getVistaUploads } from "@/lib/data/vista";
import { formatDate, formatDateTime } from "@/lib/dates";
import { toQuery } from "@/lib/search-params";
import { UPLOAD_SHEETS } from "@/lib/vista-sheet";
import { VistaUpload } from "./vista-upload";

/**
 * The Vista "Stock Closing Sheet" panel for one business date: upload the Gold and the
 * Lobby + Lounge sheet (each comes back with Physical Closing filled), then download the
 * overall closing, which checks shortages across Gold, Lobby and Lounge together.
 */
export async function VistaSheets({ date }: { date: string }) {
  const [sheets, uploads, overall] = await Promise.all([
    getVistaSheets(date, [...UPLOAD_SHEETS]),
    getVistaUploads(date),
    getOverall(date),
  ]);

  return (
    <section
      className="rounded-2xl border bg-card p-4"
      data-testid="vista-sheets"
    >
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <FileSpreadsheet className="size-4 text-primary" /> Vista Stock Closing
        Sheet
        <span className="font-normal text-muted-foreground">
          · {formatDate(date)}
        </span>
      </h2>
      <p className="text-sm text-muted-foreground">
        Upload the sheet from Vista (with the opening stock). Its Physical
        Closing column is filled from the staff closing counts and the file
        downloads, with everything else exactly as uploaded. Gold uses the Gold
        count; Lobby + Lounge adds the two counts together.
      </p>

      <ul className="mt-4 divide-y rounded-xl border">
        {sheets.map((sheet) => {
          const upload = uploads.get(sheet.key);
          return (
            <li
              key={sheet.key}
              className="flex flex-wrap items-start justify-between gap-3 p-3"
              data-testid={`vista-${sheet.key}`}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-medium">{sheet.title}</p>
                {sheet.ready ? (
                  <p className="text-xs text-muted-foreground">
                    Closing submitted by {sheet.staffNames.join(", ") || "—"}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Waiting for the closing count: {sheet.waitingFor.join(", ")}
                  </p>
                )}
                {sheet.ready && sheet.notClosed.length > 0 && (
                  <p className="text-xs text-primary">
                    Not closed yet ({sheet.notClosed.join(", ")}): staff may
                    still edit the count.
                  </p>
                )}
                {upload && (
                  <p
                    className="text-xs text-success"
                    data-testid={`vista-uploaded-${sheet.key}`}
                  >
                    Vista sheet uploaded: {upload.fileName} ·{" "}
                    {formatDateTime(upload.uploadedAt)}
                    {upload.uploadedBy && ` · ${upload.uploadedBy}`}
                  </p>
                )}
                {sheet.ready && (
                  <a
                    href={`/api/admin/vista${toQuery({ date, sheet: sheet.key })}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Download className="size-3" /> No Vista file? Download a
                    generated sheet
                  </a>
                )}
              </div>
              <div className="w-full sm:w-auto sm:max-w-md">
                <VistaUpload
                  date={date}
                  sheet={sheet.key as (typeof UPLOAD_SHEETS)[number]}
                  ready={sheet.ready}
                />
              </div>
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
              this adds the three closing counts and both Vista sheets, and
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
      </div>
    </section>
  );
}
