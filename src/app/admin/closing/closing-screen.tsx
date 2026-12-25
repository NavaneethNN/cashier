import Link from "next/link";
import { ChevronLeft, ChevronRight, CircleDashed, Lock } from "lucide-react";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sheetRows } from "@/lib/closing-sheet";
import { getClosingPeriod, type ClosingLocation } from "@/lib/data/closing";
import { closingPageVersion } from "@/lib/data/live-version";
import { addDays, formatDateLong, formatDateTime, getBusinessDate } from "@/lib/dates";
import { OPERATION_MODE_LABEL, type PreviousSheet } from "@/lib/operation-mode";
import { one, parseDate, toQuery } from "@/lib/search-params";
import { isVistaPeriod, periodInfo, VISTA_PERIODS, type VistaPeriod } from "@/lib/vista-period";
import { SHEET_GROUPS } from "@/lib/vista-products";
import { sheetTitle, type UploadSheet } from "@/lib/vista-sheet";
import { ClosingLive } from "./closing-live";
import { ClosingSheetView, type SheetViewData } from "./closing-sheet-view";
import { StaffCounts } from "./staff-counts";

type SheetTab = UploadSheet | "overall" | "counts";
const SHEET_TABS: { key: SheetTab; label: string }[] = [
  { key: "gold", label: "Gold" },
  { key: "lobby-lounge", label: "Lobby + Lounge" },
  { key: "kitchen", label: "Kitchen" },
  { key: "overall", label: "Overall" },
  { key: "counts", label: "Staff counts" },
];

/**
 * The Stock Closing screen (Admin → Stock Closing, and the store person's Stock Closing).
 * `viewer`: the admin pages (every tab, lock and unlock, the staff counts) or the store
 * person (the sheets: view, change and upload; no lock or unlock, no staff counts tab).
 * The caller checks who may see it; every action checks again on the server.
 */
export async function ClosingScreen({
  searchParams: sp,
  basePath,
  viewer,
  openingHref,
}: {
  searchParams: Record<string, string | string[] | undefined>;
  basePath: string;
  viewer: "admin" | "store";
  /** Where the physical openings are entered. */
  openingHref: string;
}) {
  const tabs = viewer === "admin" ? SHEET_TABS : SHEET_TABS.filter((t) => t.key !== "counts");
  const today = getBusinessDate();
  const date = parseDate(sp.date, today);
  const periodParam = one(sp.period);
  const period: VistaPeriod = isVistaPeriod(periodParam) ? periodParam : "morning";
  const sheetParam = one(sp.sheet);
  const sheet: SheetTab = tabs.some((t) => t.key === sheetParam) ? (sheetParam as SheetTab) : "gold";
  // The version first, then the data: a change made meanwhile is in the data and makes the next live check refresh once more, never the other way round.
  const version = await closingPageVersion(date, period);
  const data = await getClosingPeriod(date, period);
  const href = (p: Partial<{ date: string; period: VistaPeriod; sheet: SheetTab }>) =>
    `${basePath}${toQuery({ date, period, sheet, ...p })}`;

  const view: SheetViewData | null =
    sheet === "counts"
      ? null
      : sheet === "overall"
        ? {
            kind: "overall",
            date,
            period,
            periodTitle: data.period.title,
            previous: data.previous.parts.map(({ label, products }) => ({ label, products })),
            rows: sheetRows(SHEET_GROUPS.overall, data.overall.rows),
            locked: data.overall.locked,
            carry: data.overall.carry,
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
            viewer,
            openingHref: `${openingHref}${toQuery({ date, shift: period === "evening" ? "evening" : "morning" })}`,
          }
        : sheetView(data.locations.find((l) => l.key === sheet)!, {
            date,
            period,
            periodTitle: data.period.title,
            previous: data.previous.parts.map(({ label, products }) => ({ label, products })),
            viewer,
            openingHref: `${openingHref}${toQuery({ date, shift: period === "evening" ? "evening" : "morning" })}`,
          });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form method="get" action={basePath} className="flex items-center gap-1.5" aria-label="Business date">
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

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-xs text-muted-foreground" data-testid="closing-operation-mode">
          {OPERATION_MODE_LABEL[data.mode]}
          {data.split && (
            <>
              {" · "}
              <Link href={openingHref} className="underline underline-offset-2">
                Shift products
              </Link>
              : {data.split.common} common, {data.split.separate} separate per shift
            </>
          )}
          {viewer === "admin" && (
            <>
              {" · "}
              <Link href="/admin/settings" className="underline underline-offset-2">
                change in Settings
              </Link>
            </>
          )}
        </p>
        <ClosingLive date={date} period={period} version={version} />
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
        {tabs.map((t) => {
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
  base: { date: string; period: VistaPeriod; periodTitle: string; previous: PreviousSheet[]; viewer: "admin" | "store"; openingHref: string },
): SheetViewData {
  return {
    kind: "location",
    ...base,
    sheet: loc.key,
    title: sheetTitle(loc.key),
    // The sheet's own products, in its order (the Kitchen: as on the Kitchen sheet).
    rows: sheetRows(SHEET_GROUPS[loc.key], loc.rows),
    adjustments: loc.adjustments,
    carry: loc.carry,
    previousLocked: loc.previousLocked,
    previousOpen: loc.previousOpen,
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
    opening: loc.opening ? { missing: loc.opening.missing, entered: loc.opening.parts.filter((p) => p.kind === "entered").length, carried: loc.opening.parts.filter((p) => p.kind === "carried").length } : null,
    downloadHref: `/api/admin/vista${toQuery({ date: base.date, period: base.period, sheet: loc.key })}`,
  };
}

const list = (names: string[]) => (names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`);

/** Where a sheet's Vista figures come from, when the Lobby report is shared with the Kitchen. */
function vistaNote(loc: ClosingLocation): string | null {
  const n = loc.lobbyKitchen.length;
  if (loc.key === "lobby-lounge") return n > 0 ? `On the Kitchen sheet: ${list(loc.lobbyKitchen)}` : null;
  if (loc.key !== "kitchen") return null;
  if (loc.missingReport) return loc.upload ? "Lobby report required" : "Optional · Kitchen figures come from the Lobby report";
  if (!loc.upload) return n > 0 ? `From the Lobby report: ${list(loc.lobbyKitchen)}` : "No Kitchen report";
  return n > 0 ? `Also from the Lobby report: ${list(loc.lobbyKitchen)}` : null;
}
