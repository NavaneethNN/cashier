"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, CircleAlert, Loader2, Upload } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { useLiveHold } from "@/hooks/use-live-hold";
import type { VistaUploadResult } from "@/lib/vista-report";
import type { UploadSheet } from "@/lib/vista-sheet";

/**
 * The last upload's result per date and sheet, kept for this browser tab so the report
 * stays on screen when the panel refreshes.
 */
const lastResults = new Map<string, VistaUploadResult>();

/**
 * Upload Vista's Cost of Sales Report of one location (Gold, Lobby + Lounge or Kitchen) for a
 * period (morning, evening or full day). The server keeps the report's Opening,
 * Received, Sales and Vista Closing for the sheet's products.
 */
export function VistaUpload({
  date,
  period,
  sheet,
  label,
  uploaded,
}: {
  date: string;
  period: "morning" | "evening" | "day";
  sheet: UploadSheet;
  /** Button text, e.g. "Gold". */
  label: string;
  /** Already uploaded: the button offers to replace it. */
  uploaded: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  // A live page (useLiveVersion) waits for this upload and the refresh it brings.
  useLiveHold(busy || refreshing);
  const resultKey = `${date}:${period}:${sheet}`;
  const [result, setResultState] = useState<VistaUploadResult | null>(
    () => lastResults.get(resultKey) ?? null,
  );
  const setResult = (r: VistaUploadResult | null) => {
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
      body.set("period", period);
      body.set("sheet", sheet);
      body.set("file", file);
      const res = await fetch("/api/admin/vista/upload", { method: "POST", body });
      const data = (await res
        .json()
        .catch(() => ({ error: "The server could not read this file." }))) as
        | VistaUploadResult
        | { error: string };
      if (!res.ok || "error" in data) {
        setError("error" in data ? data.error : "The server could not read this file.");
        return;
      }
      setResult(data);
      startRefresh(() => router.refresh());
      if (data.noSales || data.openingDiffers?.length)
        toast.warning(`${data.title}: saved, but ${data.noSales ? "the report has no sales" : `the opening differs from the ${data.previous} closing`}. Check the report's period.`);
      else toast.success(`${data.title}: filled ${data.matched}, missing ${data.notInReport.length}.`);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const examples = (names: string[]) => `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`;
  const warnings = result
    ? [
        result.noSales
          ? `No sales in this report: every product's Sales is 0. Check the From / Until times in Vista${result.reportPeriod ? ` (this report: ${result.reportPeriod})` : ""}.`
          : null,
        result.openingDiffers?.length
          ? `Opening is not the ${result.previous} Vista closing for ${result.openingDiffers.length} product${result.openingDiffers.length === 1 ? "" : "s"} (${examples(result.openingDiffers)}). The report should start when the ${result.previous} report ended.`
          : null,
        result.mismatched.length
          ? `Opening + Received − Sales − Wastage does not equal Vista Closing: ${result.mismatched.join(", ")}`
          : null,
        result.negative.length ? `Negative opening or closing stock: ${result.negative.join(", ")}` : null,
        result.stocktake.length ? `Stocktake adjust is not zero: ${result.stocktake.join(", ")}` : null,
        result.location ? null : "The report's stock location could not be read; check it is the right location.",
      ].filter((w): w is string => w !== null)
    : [];

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept=".xls,.xlsx,.xlsm,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        data-testid={`vista-upload-${period}-${sheet}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
        }}
        disabled={busy}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className={buttonVariants({
          variant: uploaded ? "outline" : "default",
          className: "w-full",
        })}
      >
        {busy ? (
          <Loader2 className="animate-spin" />
        ) : uploaded ? (
          <CheckCircle2 className="text-success" />
        ) : (
          <Upload />
        )}{" "}
        {uploaded ? `${label} uploaded · replace` : `Upload ${label} report`}
      </button>
      {error && (
        <p className="flex items-start gap-1.5 text-sm text-destructive" role="alert">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
        </p>
      )}
      {result && (
        <div
          className="space-y-1 rounded-lg border bg-muted/30 p-3 text-xs"
          data-testid={`vista-report-${period}-${sheet}`}
        >
          <p className="flex items-center gap-1.5 text-sm font-medium text-success">
            <CheckCircle2 className="size-4" /> Read{result.location && ` · ${result.location}`}
          </p>
          <p className="font-medium" data-testid={`vista-summary-${period}-${sheet}`}>
            Filled {result.matched} · Missing {result.notInReport.length} · Warnings {warnings.length}
          </p>
          {result.reportPeriod && <p className="text-muted-foreground" data-testid={`vista-period-${period}-${sheet}`}>Report period: {result.reportPeriod}</p>}
          <p className="text-muted-foreground">
            {result.fileName} · {result.items} report items
            {result.printedAt && ` · printed ${result.printedAt}`}
          </p>
          {result.notInReport.length > 0 && (
            <details className="text-muted-foreground">
              <summary className="cursor-pointer">Not in Vista report (left blank)</summary>
              <p className="mt-1">{result.notInReport.join(", ")}</p>
            </details>
          )}
          {warnings.map((w) => (
            <p key={w} className="flex items-start gap-1 text-warning">
              <CircleAlert className="mt-0.5 size-3 shrink-0" /> {w}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
