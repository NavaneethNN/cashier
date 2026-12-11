import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ChevronLeft, Lock, PackageX } from "lucide-react";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireCounter } from "@/lib/auth/dal";
import { SHIFT_LABEL } from "@/lib/count-shift";
import { getSectionMovements, lastEntry } from "@/lib/data/movements";
import { getCountableProducts } from "@/lib/data/products";
import { staffShift } from "@/lib/data/staff-shift";
import { getEntry } from "@/lib/data/stock";
import { formatDateLong, formatTime, getBusinessDate } from "@/lib/dates";
import { SectionNav } from "../section-nav";
import { ReceiptsForm } from "./receipts-form";

export const metadata: Metadata = { title: "Receipt & Rejection" };

export default function ReceiptsPage({ params, searchParams }: PageProps<"/staff/[section]/receipts">) {
  return (
    <Suspense fallback={<ReceiptsSkeleton />}>
      <Receipts params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Receipts({
  params,
  searchParams,
}: Pick<PageProps<"/staff/[section]/receipts">, "params" | "searchParams">) {
  const { section: slug } = await params;
  const query = await searchParams;
  const { session, section } = await requireCounter(slug);
  const businessDate = getBusinessDate();
  const shift = await staffShift(query.shift, session.userId, businessDate);
  const [products, movements, entry] = await Promise.all([
    getCountableProducts(section.id),
    getSectionMovements(section.id, businessDate, shift),
    getEntry(section.id, businessDate, shift),
  ]);
  const byProduct = new Map(movements.map((m) => [m.productId, m]));
  const last = lastEntry(movements);
  const locked = Boolean(entry?.closedAt);

  return (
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
        <SectionNav slug={section.slug} shift={shift} task="receipts" />

        <section className="rounded-2xl border bg-card p-4 sm:p-5">
          <p className="text-xs font-medium tracking-widest text-primary uppercase">
            {section.name} · {SHIFT_LABEL[shift]}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{formatDateLong(businessDate)}</h1>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div className="rounded-xl bg-muted/50 p-3">
              <dt className="font-medium">Receipt</dt>
              <dd className="text-muted-foreground">Stock received at this counter during the shift.</dd>
            </div>
            <div className="rounded-xl bg-muted/50 p-3">
              <dt className="font-medium">Rejection</dt>
              <dd className="text-muted-foreground">Damaged, expired or spilled stock removed (wastage).</dd>
            </div>
          </dl>
          <p className="mt-3 text-sm text-muted-foreground" data-testid="receipts-last">
            {last
              ? `Last saved by ${last.by} · ${formatTime(last.at)}`
              : "Nothing entered yet. Leave a product blank if there is none."}
          </p>
        </section>

        {locked ? (
          <div className="flex items-center gap-3 rounded-2xl border border-success/30 bg-success/10 p-4 text-success">
            <Lock className="size-6 shrink-0" />
            <p className="font-medium">
              {SHIFT_LABEL[shift]} stock is closed by the administrator. Receipts and rejections are locked.
            </p>
          </div>
        ) : null}

        {products.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
            <PackageX className="size-8 text-muted-foreground" />
            <p className="font-medium">No products assigned yet</p>
          </div>
        ) : (
          <ReceiptsForm
            key={`${shift}:${last?.at.toISOString() ?? "new"}`}
            sectionId={section.id}
            sectionSlug={section.slug}
            businessDate={businessDate}
            shift={shift}
            locked={locked}
            rows={products.map((p) => {
              const m = byProduct.get(p.productId);
              return {
                productId: p.productId,
                productName: p.productName,
                unit: p.unit,
                receipt: m?.receipt ?? null,
                rejection: m?.rejection ?? null,
                enteredBy: m?.enteredBy ?? null,
              };
            })}
          />
        )}
      </main>
    </div>
  );
}

function ReceiptsSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5">
      <Skeleton className="h-24 w-full rounded-2xl" />
      <Skeleton className="h-40 w-full rounded-2xl" />
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-xl" />
      ))}
    </div>
  );
}
