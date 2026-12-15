import Link from "next/link";
import { ClipboardCheck, PackagePlus } from "lucide-react";
import { cn } from "cn";
import { COUNT_SHIFTS, type CountShift, SHIFT_LABEL, shiftParam } from "@/lib/count-shift";

export type SectionTask = "count" | "receipts";

const TASKS: { key: SectionTask; label: string; path: string; icon: typeof ClipboardCheck }[] = [
  { key: "count", label: "Closing count", path: "", icon: ClipboardCheck },
  { key: "receipts", label: "Receipt & Rejection", path: "/receipts", icon: PackagePlus },
];

const href = (slug: string, task: SectionTask, shift: CountShift) =>
  `/staff/${slug}${TASKS.find((t) => t.key === task)!.path}?shift=${shiftParam(shift)}`;

/**
 * The two jobs at a section, kept apart: the closing count, and the receipts and
 * rejections (often entered by someone else). Plus the shift being worked on.
 */
export function SectionNav({
  slug,
  shift,
  choices = COUNT_SHIFTS,
  task,
}: {
  slug: string;
  shift: CountShift;
  /** The closings this person may fill (a Mid shift: the morning one only). */
  choices?: CountShift[];
  task: SectionTask;
}) {
  return (
    <div className="space-y-2">
      <nav aria-label="Task" className="grid grid-cols-2 gap-2">
        {TASKS.map((t) => {
          const Icon = t.icon;
          const current = t.key === task;
          return (
            <Link
              key={t.key}
              href={href(slug, t.key, shift)}
              aria-current={current ? "page" : undefined}
              data-testid={`task-${t.key}`}
              className={cn(
                "flex h-12 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-colors",
                current
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-card text-foreground hover:bg-muted",
              )}
            >
              <Icon className="size-4" /> {t.label}
            </Link>
          );
        })}
      </nav>
      <nav
        aria-label="Shift"
        className={cn("grid gap-1 rounded-xl border bg-muted/40 p-1", choices.length > 1 ? "grid-cols-2" : "grid-cols-1")}
      >
        {choices.map((s) => (
          <Link
            key={s}
            href={href(slug, task, s)}
            aria-current={s === shift ? "page" : undefined}
            data-testid={`shift-${shiftParam(s)}`}
            className={cn(
              "flex h-10 items-center justify-center rounded-lg text-sm font-medium transition-colors",
              s === shift ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {SHIFT_LABEL[s]}
          </Link>
        ))}
      </nav>
    </div>
  );
}
