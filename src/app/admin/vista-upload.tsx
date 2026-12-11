"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, CircleAlert, Loader2, Upload } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import type { VistaUploadResult } from "@/lib/vista-report";

/**
 * The last upload's result per date and sheet, kept for this browser tab so the report
 * stays on screen when the panel refreshes.
 */
const lastResults = new Map<string, VistaUploadResult>();

/**
 * Upload Vista's Cost of Sales Report of one location (Gold, or Lobby + Lounge) for a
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
  sheet: "gold" | "lobby-lounge";
  /** Button text, e.g. "Gold". */
  label: string;
  /** Already uploaded: the button offers to replace it. */
  uploaded: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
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
      router.refresh();
      toast.success(`${data.title}: ${data.matched} products read from the Vista report.`);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const warnings = result
    ? [
        result.notInReport.length
          ? `Not in this report (left blank): ${result.notInReport.join(", ")}`
          : null,
        result.duplicates.length
          ? `Listed more than once in the report (figures added): ${result.duplicates.join(", ")}`
          : null,
        result.mismatched.length
          ? `Vista's closing does not equal opening + received − usage: ${result.mismatched.join(", ")}`
          : null,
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
            <CheckCircle2 className="size-4" /> {result.matched} of{" "}
            {result.matched + result.notInReport.length} products read
            {result.location && ` · ${result.location}`}
          </p>
          <p className="text-muted-foreground">
            {result.fileName} · {result.items} report items
            {result.printedAt && ` · printed ${result.printedAt}`}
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
