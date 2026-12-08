import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, Lock, PackageX } from "lucide-react";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { StatusBadge, StepPill } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { requireCounter } from "@/lib/auth/dal";
import { dayStatus } from "@/lib/constants";
import { getLiveState } from "@/lib/data/live";
import { getCountableProducts } from "@/lib/data/products";
import { getEntry, type Entry } from "@/lib/data/stock";
import { formatDateLong, formatTime, getBusinessDate } from "@/lib/dates";
import { formatQuantity, reductionOf } from "@/lib/quantity";
import { CountForm } from "./count-form";
import { EditableCounts, type EditRow } from "./edit-counts";
import { LiveCounted, LiveProvider, LivePeople } from "./live-provider";

export const metadata: Metadata = { title: "Stock count" };

export default function StaffPage({ params, searchParams }: PageProps<"/staff/[section]">) {
  return (
    <Suspense fallback={<StaffSkeleton />}>
      <StaffDashboard params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function StaffDashboard({
  params,
  searchParams,
}: Pick<PageProps<"/staff/[section]">, "params" | "searchParams">) {
  const { section: slug } = await params;
  // Opening is optional: closing is counted by default; `?count=opening` counts the opening first.
  const wantsOpening = (await searchParams).count === "opening";
  const { session, section } = await requireCounter(slug);
  const businessDate = getBusinessDate();
  const [entry, products] = await Promise.all([
    getEntry(section.id, businessDate),
    getCountableProducts(section.id),
  ]);

  const status = dayStatus(entry);
  // The stage being counted together right now (if any).
  const stage =
    status === "PENDING" && products.length > 0
      ? wantsOpening
        ? "OPENING"
        : "CLOSING"
      : status === "OPENING_COMPLETED"
        ? "CLOSING"
        : null;
  const hasOpening = Boolean(entry?.openingSubmittedAt);
  const live = await getLiveState(section.id, businessDate, stage, null);
  const closingDone = status === "COMPLETED" || status === "CLOSED";
  const editProps = entry && {
    businessDate,
    version: entry.updatedAt.toISOString(),
    rows: entry.items.map((i): EditRow => ({
      productId: i.productId,
      productName: i.productName,
      unit: i.unit,
      opening: i.opening,
      adjustment: i.adjustment,
      closing: i.closing,
    })),
  };
  const total = entry ? entry.items.length : products.length;

  return (
    <LiveProvider
      key={stage ?? "watch"}
      sectionId={section.id}
      sectionSlug={section.slug}
      me={session.fullName}
      businessDate={businessDate}
      stage={stage}
      initial={live}
      pageEntry={
        entry
          ? {
              status: entry.status,
              version: entry.updatedAt.toISOString(),
            }
          : null
      }
    >
      <div className="flex flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur supports-backdrop-filter:bg-card/80">
          <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-3 px-4">
            <div className="flex min-w-0 items-center gap-1">
              <Link
                href="/staff"
                className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Back to my duties"
              >
                <ChevronLeft className="size-5" />
              </Link>
              <Brand />
            </div>
            <LogoutButton iconOnly />
          </div>
        </header>

        <main className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-5 pb-36">
          <section className="rounded-2xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium tracking-widest text-primary uppercase">
                  {section.name} section
                </p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight">
                  {formatDateLong(businessDate)}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Signed in as{" "}
                  <span className="font-medium text-foreground">
                    {session.fullName}
                  </span>
                </p>
              </div>
              <StatusBadge status={status} />
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <StepInfo
                label="Opening stock"
                done={hasOpening}
                pill={hasOpening ? "Done" : entry ? "Skipped" : "Optional"}
                detail={
                  hasOpening ? (
                    `${entry!.openingStaffName} · ${formatTime(entry!.openingSubmittedAt)}`
                  ) : entry ? (
                    "Not counted today (optional)"
                  ) : stage === "OPENING" ? (
                    <LiveCounted total={total} />
                  ) : (
                    "Optional — count it only if needed"
                  )
                }
              />
              <StepInfo
                label="Closing stock"
                done={closingDone}
                pill={closingDone ? "Done" : "Pending"}
                detail={
                  closingDone ? (
                    `${entry!.closingStaffName} · ${formatTime(entry!.closingSubmittedAt)}`
                  ) : stage === "CLOSING" ? (
                    <LiveCounted total={total} />
                  ) : (
                    "Can be submitted without an opening count"
                  )
                }
              />
            </div>
            <LivePeople />
          </section>

          {status === "PENDING" &&
            (products.length === 0 ? (
              <EmptyProducts />
            ) : (
              <>
                <StageSwitch slug={section.slug} opening={wantsOpening} />
                <CountForm
                  key={wantsOpening ? "opening" : "closing"}
                  mode={wantsOpening ? "opening" : "closing"}
                  sectionId={section.id}
                  sectionSlug={section.slug}
                  countOrder={section.countOrder}
                  businessDate={businessDate}
                  rows={products.map((p) => ({
                    productId: p.productId,
                    productName: p.productName,
                    unit: p.unit,
                  }))}
                />
              </>
            ))}

          {status === "OPENING_COMPLETED" && editProps && (
            <EditableCounts
              {...editProps}
              sectionId={section.id}
              withClosing={false}
              withOpening
              prompt="Opening stock is submitted. Found a mistake? You can edit it until the administrator closes today's stock."
              buttonLabel="Edit opening"
            >
              <CountForm
                mode="closing"
                sectionId={section.id}
                sectionSlug={section.slug}
                countOrder={section.countOrder}
                businessDate={businessDate}
                rows={entry.items.map((i) => ({
                  productId: i.productId,
                  productName: i.productName,
                  unit: i.unit,
                  opening: i.opening,
                  adjustment: i.adjustment,
                }))}
              />
            </EditableCounts>
          )}

          {status === "COMPLETED" && editProps && (
            <EditableCounts
              {...editProps}
              sectionId={section.id}
              withClosing
              withOpening={hasOpening}
              prompt="Today's counts are submitted. You can still edit them until the administrator closes today's stock."
              buttonLabel="Edit counts"
            >
              <CompletedSummary entry={entry!} />
            </EditableCounts>
          )}

          {status === "CLOSED" && entry && (
            <section className="space-y-3">
              <div className="flex items-center gap-3 rounded-2xl border border-success/30 bg-success/10 p-4 text-success">
                <Lock className="size-6 shrink-0" />
                <div>
                  <p className="font-medium">
                    Today&apos;s stock is closed by the administrator.
                  </p>
                  <p className="text-sm opacity-80">
                    Counts are locked. Contact the administrator if a correction
                    is needed.
                  </p>
                </div>
              </div>
              <CompletedSummary entry={entry} />
            </section>
          )}
        </main>
      </div>
    </LiveProvider>
  );
}

/** Opening is optional: closing is counted by default, with a link to count the opening first. */
function StageSwitch({ slug, opening }: { slug: string; opening: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3 py-2.5 text-sm">
      <span className="text-muted-foreground">
        {opening
          ? "Counting the opening stock (optional). The closing stock is counted after it."
          : "Opening stock is optional — the closing count alone is enough."}
      </span>
      <Link
        href={opening ? `/staff/${slug}` : `/staff/${slug}?count=opening`}
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        data-testid="stage-switch"
      >
        {opening ? "Skip opening, count closing" : "Count opening stock first"}
        <ArrowRight className="size-4" />
      </Link>
    </div>
  );
}

function StepInfo({
  label,
  done,
  pill,
  detail,
}: {
  label: string;
  done: boolean;
  pill: string;
  detail: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border bg-background/40 px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
      <StepPill done={done} label={pill} />
    </div>
  );
}

function EmptyProducts() {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
      <PackageX className="size-8 text-muted-foreground" />
      <p className="font-medium">No products assigned yet</p>
      <p className="text-sm text-muted-foreground">
        Ask the administrator to add products to this section.
      </p>
    </div>
  );
}

function CompletedSummary({ entry }: { entry: Entry }) {
  return (
    <div className="overflow-hidden rounded-2xl border bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2.5 text-left font-medium">Product</th>
            <th className="px-3 py-2.5 text-right font-medium">Opening</th>
            <th className="px-3 py-2.5 text-right font-medium">Closing</th>
            <th className="px-3 py-2.5 text-right font-medium">
              Sale / Reduction
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {entry.items.map((item) => (
            <tr key={item.id}>
              <td className="px-3 py-2.5">
                <p className="font-medium">{item.productName}</p>
                <p className="text-xs text-muted-foreground">{item.unit}</p>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {item.opening === null ? "—" : formatQuantity(item.opening)}
                {item.adjustment !== 0 && (
                  <span className="block text-xs text-muted-foreground">
                    {item.adjustment > 0 ? "+" : ""}
                    {formatQuantity(item.adjustment)} adj.
                  </span>
                )}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {formatQuantity(item.closing)}
              </td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-primary">
                {formatQuantity(reductionOf(item.opening, item.closing, item.adjustment))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StaffSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5">
      <Skeleton className="h-10 w-40" />
      <Skeleton className="h-40 w-full rounded-2xl" />
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-xl" />
      ))}
    </div>
  );
}
