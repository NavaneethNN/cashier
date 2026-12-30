"use client";

import { type ReactNode, useContext } from "react";
import { cn } from "cn";
import { ArrowRight, CheckCircle2, CircleAlert, CircleDashed, Clock, Lock, LockOpen } from "lucide-react";
import Link from "next/link";
import { AreaLink, usePermit } from "@/components/permit";
import type { DayStatus } from "@/lib/constants";
import { VistaUpload } from "../../vista-upload";
import { SheetLayout } from "./contexts";
import { milli, q } from "./format";
import type { SheetViewData } from "./types";

/** A section's count status; opens the count (to view, correct, close or reopen it) once there is one. */
function SectionChip({ name, status, entryId }: { name: string; status: DayStatus; entryId: string | null }) {
  const done = status === "COMPLETED" || status === "CLOSED";
  const Icon = status === "CLOSED" ? Lock : done ? CheckCircle2 : status === "OPENING_COMPLETED" ? Clock : CircleDashed;
  const className = cn(
    "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium",
    done ? "border-success/30 bg-success/10 text-success" : "border-border bg-muted text-muted-foreground",
    entryId && (done ? "hover:bg-success/20" : "hover:bg-muted/70 hover:text-foreground"),
  );
  const content = (
    <>
      <Icon className="size-3.5" aria-hidden />
      {name}
      <span className="font-normal opacity-80">{status === "CLOSED" ? "closed" : done ? "submitted" : "counting"}</span>
      {entryId && <ArrowRight className="size-3 opacity-70" aria-hidden />}
    </>
  );
  return entryId ? (
    <Link href={`/admin/closing/counts/${entryId}`} className={className} title={`Open the ${name} count`}>
      {content}
    </Link>
  ) : (
    <span className={className}>{content}</span>
  );
}

export function LocationHeader({ data }: { data: Extract<SheetViewData, { kind: "location" }> }) {
  const { canEdit } = usePermit();
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">
            {data.title} · {data.periodTitle}
          </h3>
        </div>
        {data.lock ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
            <Lock className="size-3.5" /> Locked{data.lock.by ? ` by ${data.lock.by}` : ""} · {data.lock.at}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium text-muted-foreground">
            <LockOpen className="size-3.5" /> Open for changes
          </span>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="min-w-0 space-y-1.5 rounded-xl bg-muted/50 p-3">
          <p className="text-xs font-medium text-muted-foreground">Staff closing count → Physical closing</p>
          <div className="flex flex-wrap gap-1.5">
            {data.sections.map((s) => (
              <SectionChip key={s.slug} name={s.name} status={s.status} entryId={s.entryId} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {data.staffNames.length > 0 ? (
              <>
                Counted by <span className="text-foreground">{data.staffNames.join(", ")}</span>
              </>
            ) : (
              "No closing count submitted yet."
            )}
            {!data.lock && data.notClosed.length > 0 && <> · staff can still edit until you lock</>}
          </p>
        </div>
        <div className="min-w-0 space-y-1.5 rounded-xl bg-muted/50 p-3">
          <p className="text-xs font-medium text-muted-foreground">Vista Cost of Sales report</p>
          {data.lock ? (
            <p className="flex items-center gap-1.5 text-sm">
              <CheckCircle2 className="size-4 text-success" /> {data.upload?.fileName ?? (data.vistaIn ? "From the Lobby report" : "Uploaded")}
            </p>
          ) : !canEdit ? (
            !data.upload && <p className="text-sm text-muted-foreground">{data.vistaIn ? "From the Lobby report" : "Not uploaded yet"}</p>
          ) : (
            <VistaUpload date={data.date} period={data.period} sheet={data.sheet} label={data.title} uploaded={Boolean(data.upload)} />
          )}
          {data.upload && (
            <p className="truncate text-xs text-muted-foreground" title={data.upload.fileName}>
              {data.upload.fileName} · {data.upload.at}
              {data.upload.by && ` · ${data.upload.by}`}
            </p>
          )}
          {data.vistaNote && (
            <p className="text-xs text-muted-foreground" data-testid="closing-vista-note">
              {data.vistaNote}
            </p>
          )}
        </div>
      </div>

      <OpeningNote data={data} />
      <Checks data={data} />
    </div>
  );
}

/** Where the sheet's physical opening comes from, and what is still missing (Physical variance stays blank until then). */
function OpeningNote({ data }: { data: Extract<SheetViewData, { kind: "location" }> }) {
  const o = data.opening;
  if (!o) return null;
  const link = (
    <AreaLink area="opening" href={data.openingHref} className="font-medium underline underline-offset-2">
      Physical opening
    </AreaLink>
  );
  if (o.missing.length > 0)
    return (
      <p className="flex items-start gap-1.5 text-xs text-amber-800" data-testid="closing-opening-missing">
        <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
        <span>
          No physical opening for {o.missing.join(" and ")}, so Physical variance is blank. Enter it in {link}.
        </span>
      </p>
    );
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground" data-testid="closing-opening-note">
      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
      <span>
        Physical opening: {o.entered > 0 && `${o.entered} entered by the store`}
        {o.entered > 0 && o.carried > 0 && ", "}
        {o.carried > 0 && `${o.carried} carried forward from the closing count`}. {link}
      </span>
    </p>
  );
}

/**
 * Staff Receipt & Rejection against Vista, and the report's own warnings. Only the staff
 * columns the sheet shows are checked: a hidden one has nothing in it (see closing-columns.ts).
 */
function Checks({ data }: { data: Extract<SheetViewData, { kind: "location" }> }) {
  const layout = useContext(SheetLayout);
  if (!data.vistaIn) return null;
  const receipt = layout.shows("staffReceipt");
  const rejection = layout.shows("staffRejection");
  const what = receipt && rejection ? "Receipt & Rejection" : receipt ? "Receipt" : "Rejection";
  const flagged = data.rows.filter((r) => r.flags.length > 0);
  const receiptOff = (d: (typeof data.receiptDiffs)[number]) => milli(d.staffReceipt) !== milli(d.vistaReceived);
  const rejectionOff = (d: (typeof data.receiptDiffs)[number]) => milli(d.staffRejection) !== milli(d.vistaWastage);
  const diffs = data.receiptDiffs.filter((d) => (receipt && receiptOff(d)) || (rejection && rejectionOff(d)));
  if (flagged.length === 0 && diffs.length === 0)
    return (
      <p className="flex items-center gap-1.5 text-xs text-success">
        <CheckCircle2 className="size-3.5" />
        {data.receiptsEntered === 0 || (!receipt && !rejection) ? "No Vista warnings" : `No Vista warnings · ${what} match${receipt && rejection ? "" : "es"}`}
      </p>
    );
  return (
    <details className="rounded-xl border p-2.5 text-xs" data-testid="closing-checks">
      <summary className="cursor-pointer font-medium text-warning">
        <CircleAlert className="mr-1 inline size-3.5" />
        {[
          flagged.length && `${flagged.length} Vista warning${flagged.length === 1 ? "" : "s"}`,
          diffs.length && `${what} differ${receipt && rejection ? "" : "s"} for ${diffs.length} product${diffs.length === 1 ? "" : "s"}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </summary>
      {flagged.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {flagged.map((r) => (
            <li key={r.name}>
              <span className="font-medium">{r.name}:</span> {r.flags.join("; ")}
            </li>
          ))}
        </ul>
      )}
      {diffs.length > 0 && (
        <table className="mt-2 w-full">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-0.5 text-left font-medium">Product</th>
              {receipt && <th className="py-0.5 text-right font-medium">Receipt staff / Vista</th>}
              {rejection && <th className="py-0.5 text-right font-medium">Rejection staff / Vista</th>}
            </tr>
          </thead>
          <tbody>
            {diffs.map((d) => (
              <tr key={d.name}>
                <td className="py-0.5">{d.name}</td>
                {receipt && (
                  <td className={cn("py-0.5 text-right tabular-nums", receiptOff(d) && "text-destructive")}>
                    {q(d.staffReceipt)} / {q(d.vistaReceived)}
                  </td>
                )}
                {rejection && (
                  <td className={cn("py-0.5 text-right tabular-nums", rejectionOff(d) && "text-destructive")}>
                    {q(d.staffRejection)} / {q(d.vistaWastage)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}

export function OverallHeader({ data }: { data: Extract<SheetViewData, { kind: "overall" }> }) {
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">Overall · {data.periodTitle}</h3>
        </div>
        {data.locked && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
            <Lock className="size-3.5" /> All locked
          </span>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {data.locations.map((l) => (
          <a key={l.key} href={l.href} className="flex items-center justify-between gap-2 rounded-xl bg-muted/50 p-3 text-sm hover:bg-muted">
            <span className="font-medium">{l.title}</span>
            <span className="flex flex-wrap justify-end gap-1.5 text-xs">
              <Pill ok={l.ready}>{l.ready ? "Counts in" : "Counting"}</Pill>
              <Pill ok={l.vistaIn}>{l.vista}</Pill>
              {l.locked && (
                <Pill ok>
                  <Lock className="size-3" /> Locked
                </Pill>
              )}
            </span>
          </a>
        ))}
      </div>
    </div>
  );
}

function Pill({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full border px-2 font-medium",
        ok ? "border-success/30 bg-success/10 text-success" : "border-border bg-background text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}
