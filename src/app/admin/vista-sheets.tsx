import { Download, FileSpreadsheet } from "lucide-react";
import { formatDate } from "@/lib/dates";
import { toQuery } from "@/lib/search-params";
import type { FilledVistaSheet, UPLOAD_SHEETS } from "@/lib/vista-sheet";
import { VistaUpload } from "./vista-upload";

/** Download of the Vista "Stock Closing Sheet" with Physical Closing filled from the staff counts. */
export function VistaSheets({
  date,
  sheets,
}: {
  date: string;
  sheets: FilledVistaSheet[];
}) {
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
        {sheets.map((sheet) => (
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
                  Not closed yet ({sheet.notClosed.join(", ")}): staff may still
                  edit the count.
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
        ))}
      </ul>
    </section>
  );
}
