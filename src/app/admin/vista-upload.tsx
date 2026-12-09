"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, CircleAlert, Loader2, Upload } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatDate } from "@/lib/dates";
import type { VistaFillReport } from "@/lib/vista-fill";

type Result = {
  fileName: string;
  file: string;
  report: VistaFillReport;
  title: string;
  date: string;
  notClosed: string[];
  staffNames: string[];
};

/**
 * The last upload's result per date and sheet, kept for this browser tab so the report
 * stays on screen when the panel refreshes (to show the overall closing).
 */
const lastResults = new Map<string, Result>();

function download(base64: string, fileName: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Upload the Vista Stock Closing Sheet for one sheet (Gold, or Lobby + Lounge): the
 * server fills its Physical Closing column from the closing counts and the filled
 * file downloads straight away. Nothing is stored.
 */
export function VistaUpload({
  date,
  sheet,
  ready,
}: {
  date: string;
  sheet: "gold" | "lobby-lounge";
  ready: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const resultKey = `${date}:${sheet}`;
  const [result, setResultState] = useState<Result | null>(() => lastResults.get(resultKey) ?? null);
  const setResult = (r: Result | null) => {
    if (r) lastResults.set(resultKey, r);
    else lastResults.delete(resultKey);
    setResultState(r);
  };
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.set("date", date);
      body.set("sheet", sheet);
      body.set("file", file);
      const res = await fetch("/api/admin/vista/fill", {
        method: "POST",
        body,
      });
      const data = (await res
        .json()
        .catch(() => ({ error: "The server could not fill this file." }))) as
        Result | { error: string };
      if (!res.ok || "error" in data) {
        setError(
          "error" in data ? data.error : "The server could not fill this file.",
        );
        return;
      }
      download(data.file, data.fileName);
      setResult(data);
      // Show the upload, and the overall closing once both sheets are in.
      router.refresh();
      toast.success(
        `${data.title}: ${data.report.filled} Physical Closing values filled. Downloading the sheet.`,
      );
    } catch {
      setError(
        "Could not reach the server. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const r = result?.report;
  const warnings = r
    ? [
        r.sheetDate && r.sheetDate !== date
          ? `The sheet's DATE is ${formatDate(r.sheetDate)}, but the counts are for ${formatDate(date)}.`
          : null,
        r.notCounted.length
          ? `Left as in the sheet (not counted): ${r.notCounted.join(", ")}`
          : null,
        r.notInSheet.length
          ? `Counted but not found in the sheet: ${r.notInSheet.join(", ")}`
          : null,
        r.formulaCells.length
          ? `Has a formula in Physical Closing, left unchanged: ${r.formulaCells.join(", ")}`
          : null,
        r.duplicates.length
          ? `Listed twice in the sheet, left unchanged: ${r.duplicates.join(", ")}`
          : null,
        r.replaced.length
          ? `Already had a Physical Closing value, replaced by the count: ${r.replaced.join(", ")}`
          : null,
        !r.hasVistaClosing
          ? "This sheet has no Vista Closing column, so it cannot be used for the overall closing."
          : null,
        result.notClosed.length
          ? `Not closed yet (${result.notClosed.join(", ")}): staff may still edit the count.`
          : null,
      ].filter((w): w is string => w !== null)
    : [];

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        data-testid={`vista-upload-${sheet}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
        }}
        disabled={!ready || busy}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={!ready || busy}
        className={buttonVariants({ className: "w-full sm:w-auto" })}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Upload />} Upload Vista
        sheet
      </button>
      {error && (
        <p
          className="flex items-start gap-1.5 text-sm text-destructive"
          role="alert"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
        </p>
      )}
      {r && result && (
        <div
          className="space-y-1 rounded-lg border bg-muted/30 p-3 text-xs"
          data-testid={`vista-report-${sheet}`}
        >
          <p className="flex items-center gap-1.5 text-sm font-medium text-success">
            <CheckCircle2 className="size-4" /> {r.filled} of {r.rows} products
            filled in “{r.sheetName}”
          </p>
          <p className="text-muted-foreground">
            Downloaded {result.fileName}. Only the Physical Closing cells were
            written; everything else is as uploaded.{" "}
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => download(result.file, result.fileName)}
            >
              Download again
            </button>
          </p>
          {warnings.map((w) => (
            <p key={w} className="flex items-start gap-1 text-muted-foreground">
              <CircleAlert className="mt-0.5 size-3 shrink-0" /> {w}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
