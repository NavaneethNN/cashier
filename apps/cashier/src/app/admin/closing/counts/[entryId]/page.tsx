import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { AuditList } from "@/components/audit-list";
import { CloseEntryButton, ReopenEntryButton } from "@/components/close-stock-buttons";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@kg/ui/button";
import { TableSkeleton } from "@/components/skeletons";
import { LockOnly, PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { dayStatus } from "@/lib/constants";
import { getEntityHistory } from "@/lib/data/audit";
import { stockEntryVersion } from "@/lib/data/live-version";
import { getSections } from "@/lib/data/sections";
import { getEntryById, getLatestCountEdits } from "@/lib/data/stock";
import { lastEditAfterSubmit } from "@/lib/closing-edits";
import { SHIFT_LABEL } from "@/lib/count-shift";
import { formatDateLong, formatDateTime } from "@kg/core/dates";
import { toQuery } from "@/lib/search-params";
import { uuidSchema } from "@/lib/validation";
import { EntryEditor } from "./entry-editor";

export const metadata: Metadata = { title: "Stock count" };

export default function EntryPage({ params }: PageProps<"/admin/closing/counts/[entryId]">) {
  return (
    <Suspense fallback={<TableSkeleton rows={9} />}>
      <EntryDetail params={params} />
    </Suspense>
  );
}

async function EntryDetail({ params }: Pick<PageProps<"/admin/closing/counts/[entryId]">, "params">) {
  const session = await requirePermission("closing");
  const { entryId } = await params;
  if (!uuidSchema.safeParse(entryId).success) notFound();
  // The live version first, then the data (see src/lib/data/live-version.ts).
  const live = await stockEntryVersion(entryId);
  const [entry, sections, history, edits] = await Promise.all([
    getEntryById(entryId),
    getSections(),
    getEntityHistory("stock_entry", entryId),
    getLatestCountEdits([entryId]),
  ]);
  if (!entry) notFound();
  const latest = edits.get(entryId);
  const lastEdit = entry.status === "COMPLETED" ? lastEditAfterSubmit(entry.closingSubmittedAt, latest ? [latest] : []) : null;
  const section = sections.find((s) => s.id === entry.sectionId);
  const status = dayStatus(entry);
  const sectionName = section?.name ?? "section";

  return (
    <PermitProvider access={session.access} area="closing">
      <div className="space-y-3">
        <Link
          href={`/admin/closing${toQuery({ date: entry.businessDate, period: entry.shift === "MORNING" ? "morning" : "evening", sheet: "counts" })}`}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to staff counts
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium tracking-widest text-primary uppercase">
              {section?.name} · {SHIFT_LABEL[entry.shift]} closing
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{formatDateLong(entry.businessDate)}</h1>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={status} />
            <LockOnly>
              {status === "COMPLETED" && <CloseEntryButton entryId={entry.id} sectionName={sectionName} />}
              {status === "CLOSED" && <ReopenEntryButton entryId={entry.id} sectionName={sectionName} />}
            </LockOnly>
            <a
              href={`/api/admin/export${toQuery({ from: entry.businessDate, to: entry.businessDate, section: section?.slug })}`}
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              <Download /> Excel
            </a>
          </div>
        </div>
      </div>

      <p className="rounded-xl border bg-muted/30 px-4 py-2.5 text-sm text-muted-foreground">
        {status === "CLOSED"
          ? `Closed ${formatDateTime(entry.closedAt)}`
          : status === "COMPLETED"
            ? "Closing submitted · open for staff edits"
            : "Counting in progress"}
      </p>

      <dl className="grid gap-3 rounded-2xl border bg-card p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Opening counted by</dt>
          <dd className="font-medium">{entry.openingStaffName ?? <span className="text-muted-foreground">Not counted (optional)</span>}</dd>
          <dd className="text-xs text-muted-foreground">{formatDateTime(entry.openingSubmittedAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Closing counted by</dt>
          <dd className="font-medium">{entry.status === "COMPLETED" ? entry.closingStaffName : <span className="text-warning">Not submitted</span>}</dd>
          <dd className="text-xs text-muted-foreground">{formatDateTime(entry.closingSubmittedAt)}</dd>
        </div>
        {lastEdit && (
          <div className="sm:col-span-2" data-testid="closing-edited">
            <dt className="text-xs text-muted-foreground">Last edited by</dt>
            <dd className="font-medium">{lastEdit.by ?? "Unknown"}</dd>
            <dd className="text-xs text-muted-foreground">{formatDateTime(lastEdit.at)}</dd>
          </div>
        )}
      </dl>

      <EntryEditor
        entry={{
          id: entry.id,
          status: entry.status,
          version: entry.updatedAt.toISOString(),
          openingStaffName: entry.openingStaffName ?? "",
          closingStaffName: entry.closingStaffName ?? "",
          items: entry.items.map((i) => ({
            id: i.id,
            productName: i.productName,
            unit: i.unit,
            opening: i.opening,
            adjustment: i.adjustment,
            closing: i.closing,
            openingCountedBy: i.openingCountedBy,
            closingCountedBy: i.closingCountedBy,
          })),
        }}
        live={live}
      />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">History</h2>
        <AuditList rows={history} empty="No history recorded." />
      </section>
    </PermitProvider>
  );
}
