import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "cn";
import { OpeningCard, type OpeningCardData } from "@/components/opening-entry";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type CountShift, parseShiftParam, SHIFT_LABEL, shiftParam } from "@/lib/count-shift";
import { getOpeningScreen } from "@/lib/data/openings";
import { addDays, formatDateLong, formatDateTime, getBusinessDate } from "@/lib/dates";
import { OPERATION_MODE_HINT, OPERATION_MODE_LABEL } from "@/lib/operation-mode";
import { one, parseDate, toQuery } from "@/lib/search-params";

/** A short fingerprint of the figures a card opens with. */
function figuresKey(card: OpeningCardData): string {
  const text = JSON.stringify(card.saved ? card.saved.figures : (card.carried?.figures ?? {}));
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * The physical opening screen (the store person's home, and Admin → Physical Opening):
 * a date, Morning or Evening, and one card per section (Gold, Lobby, Lounge, Kitchen).
 * The caller checks who may see it.
 */
export async function OpeningScreen({ searchParams, basePath }: { searchParams: Record<string, string | string[] | undefined>; basePath: string }) {
  const today = getBusinessDate();
  const date = parseDate(searchParams.date, today);
  const shift: CountShift = parseShiftParam(one(searchParams.shift)) ?? "MORNING";
  const { mode, cards } = await getOpeningScreen(date);
  const href = (p: Partial<{ date: string; shift: string }>) => `${basePath}${toQuery({ date, shift: shiftParam(shift), ...p })}`;
  const shown: OpeningCardData[] = cards
    .filter((c) => c.shift === shift)
    .map((c) => ({ ...c, saved: c.saved ? { ...c.saved, at: formatDateTime(c.saved.at) } : null }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form method="get" action={basePath} className="flex items-center gap-1.5" aria-label="Business date">
          <input type="hidden" name="shift" value={shiftParam(shift)} />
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

      <nav className="grid grid-cols-2 gap-1 rounded-xl border bg-muted/60 p-1" aria-label="Shift">
        {(["MORNING", "EVENING"] as const).map((s) => {
          const active = s === shift;
          return (
            <Link
              key={s}
              href={href({ shift: shiftParam(s) })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-lg px-2 py-2 text-center text-sm font-medium transition-colors",
                active ? "bg-card text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:bg-card/60",
              )}
            >
              {SHIFT_LABEL[s]} opening
            </Link>
          );
        })}
      </nav>

      <p className="text-xs text-muted-foreground" data-testid="operation-mode-note">
        {OPERATION_MODE_LABEL[mode]}: {OPERATION_MODE_HINT[mode]} Figures from the closing count are filled in until you save. Leave a product blank if it was not counted.
      </p>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">No sections to show.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {shown.map((card) => (
            // Keyed by what the form opens with, so new saved or carried figures replace stale ones.
            <OpeningCard key={`${date}:${card.sectionId}:${card.shift}:${card.version ?? "new"}:${figuresKey(card)}`} date={date} card={card} />
          ))}
        </div>
      )}
    </div>
  );
}
