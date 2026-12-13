import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, CircleDashed, Lock } from "lucide-react";
import { cn } from "cn";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { sheetRows } from "@/lib/closing-sheet";
import { getClosingPeriod, type ClosingLocation } from "@/lib/data/closing";
import { addDays, formatDateLong, formatDateTime, getBusinessDate } from "@/lib/dates";
import { one, parseDate, toQuery } from "@/lib/search-params";
import { isVistaPeriod, periodInfo, VISTA_PERIODS, type VistaPeriod } from "@/lib/vista-period";
import { SHEET_GROUPS } from "@/lib/vista-products";
import { sheetTitle, type UploadSheet } from "@/lib/vista-sheet";
import { ClosingSheetView, type SheetViewData } from "./closing-sheet-view";
import { StaffCounts } from "./staff-counts";

export const metadata: Metadata = { title: "Stock closing" };

type SheetTab = UploadSheet | "overall" | "counts";
const SHEET_TABS: { key: SheetTab; label: string }[] = [
  { key: "gold", label: "Gold" },
  { key: "lobby-lounge", label: "Lobby + Lounge" },
  { key: "kitchen", label: "Kitchen" },
  { key: "overall", label: "Overall" },
  { key: "counts", label: "Staff counts" },
];

export default function ClosingPage({ searchParams }: PageProps<"/admin/closing">) {
  return (
    <>
      <PageHeader
        title="Stock Closing"
        description="Upload the Vista report, check each product, adjust where needed, then download the sheet and lock the closing. Staff counts shows every section's count, to view, correct, close or reopen it."
      />
      <Suspense fallback={<Skeleton className="h-[560px] rounded-2xl" />}>
        <Closing searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Closing({ searchParams }: Pick<PageProps<"/admin/closing">, "searchParams">) {
  await requireAdmin();
  const sp = await searchParams;
  const today = getBusinessDate();
  const date = parseDate(sp.date, today);
  const periodParam = one(sp.period);
  const period: VistaPeriod = isVistaPeriod(periodParam) ? periodParam : "morning";
  const sheetParam = one(sp.sheet);
  const sheet: SheetTab = SHEET_TABS.some((t) => t.key === sheetParam) ? (sheetParam as SheetTab) : "gold";
  const data = await getClosingPeriod(date, period);
  const href = (p: Partial<{ date: string; period: VistaPeriod; sheet: SheetTab }>) =>
    `/admin/closing${toQuery({ date, period, sheet, ...p })}`;

  const view: SheetViewData | null =
    sheet === "counts"
      ? null
      : sheet === "overall"
        ? {
            kind: "overall",
            date,
            period,
            periodTitle: data.period.title,
            rows: sheetRows(SHEET_GROUPS.overall, data.overall.rows),
            locked: data.overall.locked,
            withVista: data.overall.withVista,
            ready: data.overall.ready,
            locations: data.locations.map((l) => ({
              key: l.key,
              title: sheetTitle(l.key),
              vistaIn: l.vistaIn,
              vista: l.upload ? "Vista in" : l.vistaIn ? "Vista from Lobby" : "No Vista",
              ready: l.ready,
              locked: l.lock !== null,
              href: href({ sheet: l.key }),
            })),
            downloadHref: `/api/admin/vista${toQuery({ date, period })}`,
          }
        : sheetView(data.locations.find((l) => l.key === sheet)!, {
            date,
            period,
            periodTitle: data.period.title,
          });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form method="get" className="flex items-center gap-1.5" aria-label="Business date">
          <input type="hidden" name="period" value={period} />
          <input type="hidden" name="sheet" value={sheet} />
          <Link href={href({ date: addDays(date, -1) })} className={buttonVariants({ variant: "outline", size: "icon-lg" })} aria-label="Previous day">
            <ChevronLeft />
          </Link>
          <Input type="date" name="date" defaultValue={date} max={today} className="h-9 w-40" aria-label="Business date" required />
          <Link
            href={href({ date: addDays(date, 1) })}
            className={buttonVariants({ variant: "outline", size: "icon-lg", className: date >= today ? "pointer-events-none opacity-40" : undefined })}
            aria-label="Next day"
            aria-disabled={date >= today}
          >
            <ChevronRight />
          </Link>
          <button type="submit" className={buttonVariants({ variant: "secondary", size: "lg" })}>
            Show
          </button>
        </form>
        <h2 className="text-lg font-semibold">
          {formatDateLong(date)}
          {date === today && <span className="ml-2 text-sm font-normal text-muted-foreground">Today</span>}
        </h2>
      </div>

      {/* Period: morning, evening, full day */}
      <nav className="grid grid-cols-3 gap-1 rounded-xl border bg-muted/60 p-1" aria-label="Closing period">
        {VISTA_PERIODS.map((p) => {
          const active = p.key === period;
          return (
            <Link
              key={p.key}
              href={href({ period: p.key })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-w-0 flex-col items-center justify-center rounded-lg px-2 py-1.5 text-center transition-colors sm:py-2",
                active ? "bg-card shadow-sm ring-1 ring-border" : "text-muted-foreground hover:bg-card/60",
              )}
            >
              <span className={cn("truncate text-sm font-medium", active && "text-foreground")}>
                {p.key === "day" ? "Full day" : p.title}
              </span>
            </Link>
          );
        })}
      </nav>

      {/* Sheet: Gold, Lobby + Lounge, Overall */}
      <nav className="flex gap-1 overflow-x-auto border-b [scrollbar-width:none]" aria-label="Closing sheet">
        {SHEET_TABS.map((t) => {
          const active = t.key === sheet;
          const loc = data.locations.find((l) => l.key === t.key);
          const locked = loc ? loc.lock !== null : t.key === "overall" && data.overall.locked;
          return (
            <Link
              key={t.key}
              href={href({ sheet: t.key })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm whitespace-nowrap",
                active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {locked ? (
                <Lock className="size-3.5 text-success" aria-label="Locked" />
              ) : loc && !loc.vistaIn ? (
                <CircleDashed className="size-3.5" aria-label="Vista report not uploaded" />
              ) : null}
            </Link>
          );
        })}
      </nav>

      {view ? (
        <ClosingSheetView key={`${date}:${period}:${sheet}`} data={view} />
      ) : (
        <StaffCounts date={date} shifts={periodInfo(period).movementShifts} />
      )}
    </div>
  );
}

function sheetView(
  loc: ClosingLocation,
  base: { date: string; period: VistaPeriod; periodTitle: string },
): SheetViewData {
  return {
    kind: "location",
    ...base,
    sheet: loc.key,
    title: sheetTitle(loc.key),
    // The sheet's own products, in its order (the Kitchen: as on the Kitchen sheet).
    rows: sheetRows(SHEET_GROUPS[loc.key], loc.rows),
    adjustments: loc.adjustments,
    ready: loc.ready,
    waitingFor: loc.waitingFor,
    notClosed: loc.notClosed,
    staffNames: loc.staffNames,
    sections: loc.sections,
    upload: loc.upload
      ? { fileName: loc.upload.fileName, at: formatDateTime(loc.upload.uploadedAt), by: loc.upload.uploadedBy }
      : null,
    vistaIn: loc.vistaIn,
    missingReport: loc.missingReport,
    vistaNote: vistaNote(loc),
    lock: loc.lock ? { at: formatDateTime(loc.lock.at), by: loc.lock.by } : null,
    receiptDiffs: loc.receiptDiffs,
    receiptsEntered: loc.receiptsEntered,
    downloadHref: `/api/admin/vista${toQuery({ date: base.date, period: base.period, sheet: loc.key })}`,
  };
}

const list = (names: string[]) => (names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`);

/** Where a sheet's Vista figures come from, when the Lobby report is shared with the Kitchen. */
function vistaNote(loc: ClosingLocation): string | null {
  const n = loc.lobbyKitchen.length;
  const products = `${n} product${n === 1 ? "" : "s"}`;
  if (loc.key === "lobby-lounge")
    return n > 0 ? `The Kitchen's products in this report (${list(loc.lobbyKitchen)}) are on the Kitchen sheet.` : null;
  if (loc.key !== "kitchen") return null;
  if (loc.missingReport)
    return loc.upload
      ? "Upload the Lobby report too: it may hold figures for the Kitchen's products."
      : "Optional. Without it, the Kitchen's figures come from the Lobby report (not uploaded yet).";
  if (!loc.upload)
    return n > 0
      ? `No Kitchen report: the Kitchen's figures come from the Lobby report (${products}: ${list(loc.lobbyKitchen)}).`
      : "No Kitchen report, and the Lobby report has none of the Kitchen's products.";
  return n > 0 ? `Also from the Lobby report: ${products} (${list(loc.lobbyKitchen)}), added to this report.` : null;
}
