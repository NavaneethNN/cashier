"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CopyPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { copyShifts, setShift } from "@/actions/shifts";
import { Button } from "@/components/ui/button";
import type { StaffMember } from "@/lib/allocation";
import { addDays, formatDate, formatDateLong } from "@/lib/dates";
import { type Shift, SHIFTS } from "@/lib/shifts";

type Person = StaffMember & { teams: string[] };
type Props = {
  today: string;
  date: string;
  minDate: string;
  maxDate: string;
  teams: { id: string; name: string }[];
  staff: Person[];
  shifts: Record<string, Shift>;
};

/** The admin (duty officer) sets each person's shift for a day; each tap saves. */
export function ShiftBoard({ today, date, minDate, maxDate, teams, staff, shifts: initial }: Props) {
  const router = useRouter();
  const [shifts, setShifts] = useState<Record<string, Shift | undefined>>(initial);
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [copying, startCopy] = useTransition();
  const go = (d: string) => router.push(`/admin/shifts?date=${d}`);

  const choose = async (id: string, shift: Shift | null) => {
    const before = shifts[id];
    setShifts((s) => ({ ...s, [id]: shift ?? undefined }));
    setSaving((s) => new Set(s).add(id));
    const result = await setShift({ businessDate: date, userId: id, shift }).catch(() => null);
    setSaving((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
    if (!result?.ok) {
      setShifts((s) => ({ ...s, [id]: before }));
      toast.error(result?.error ?? "Could not reach the server. Try again.");
    }
  };

  const groups = [
    ...teams.map((t) => ({ key: t.id, name: t.name, people: staff.filter((s) => s.teams.includes(t.id)) })),
    { key: "none", name: "No team", people: staff.filter((s) => s.teams.length === 0) },
  ].filter((g) => g.people.length > 0);
  const unset = staff.filter((s) => !shifts[s.id]).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto font-medium">{formatDateLong(date)}</p>
        <div className="flex items-center gap-1 rounded-xl border p-1">
          {[
            { d: today, label: "Today" },
            { d: addDays(today, 1), label: "Tomorrow" },
          ].map((c) => (
            <button
              key={c.d}
              type="button"
              onClick={() => go(c.d)}
              className={cn("h-8 rounded-lg px-3 text-sm font-medium", date === c.d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
            >
              {c.label}
            </button>
          ))}
          <input
            type="date"
            aria-label="Pick a date"
            className="h-8 rounded-lg bg-transparent px-2 text-sm [color-scheme:dark]"
            value={date}
            min={minDate}
            max={maxDate}
            onChange={(e) => e.target.value && go(e.target.value)}
          />
        </div>
        <Button
          variant="outline"
          disabled={copying || unset === 0}
          onClick={() =>
            startCopy(async () => {
              const result = await copyShifts({ businessDate: date }).catch(() => null);
              if (!result) return void toast.error("Could not reach the server. Try again.");
              if (!result.ok) return void toast.error(result.error);
              toast.success(`Copied ${result.data!.copied} shift${result.data!.copied === 1 ? "" : "s"} from ${formatDate(result.data!.from!)}.`);
              router.refresh();
            })
          }
        >
          {copying ? <Loader2 className="animate-spin" /> : <CopyPlus />} Copy previous day
        </Button>
      </div>

      <p className="text-sm text-muted-foreground" data-testid="shift-unset">
        {unset === 0 ? "Everyone has a shift." : `${unset} without a shift.`}
      </p>

      {staff.length === 0 && <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">No staff yet.</p>}

      {groups.map((g) => (
        <section key={g.key} className="rounded-2xl border bg-card">
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
            <h2 className="font-semibold">{g.name}</h2>
            {SHIFTS.map((sh) => (
              <span key={sh.id} className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                {sh.label} · {g.people.filter((p) => shifts[p.id] === sh.id).length}
              </span>
            ))}
          </div>
          <ul className="divide-y">
            {g.people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <span className="min-w-0 flex-1 truncate font-medium">
                  {p.fullName}
                  {p.role === "TL" && <span className="ml-1 rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
                  {saving.has(p.id) && <Loader2 className="ml-2 inline size-3.5 animate-spin text-muted-foreground" />}
                </span>
                <div role="radiogroup" aria-label={`${p.fullName} shift`} className="flex shrink-0 gap-1">
                  {SHIFTS.map((sh) => {
                    const on = shifts[p.id] === sh.id;
                    return (
                      <button
                        key={sh.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        title={sh.hours}
                        onClick={() => void choose(p.id, on ? null : sh.id)}
                        className={cn("h-9 rounded-lg border px-3 text-sm", on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
                      >
                        {sh.label}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
