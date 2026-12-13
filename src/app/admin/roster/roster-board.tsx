"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChefHat, CopyPlus, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { copyRoster, setShift, setTeams } from "@/actions/roster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { StaffMember } from "@/lib/allocation";
import { addDays, formatDateLong } from "@/lib/dates";
import { colorOf, type RosterEntry, shiftHours, WEEK_OFF, type WorkShift } from "@/lib/shifts";
import { FixedStaffCard, type FixedTeamView } from "./fixed-staff";

type Props = {
  today: string;
  date: string;
  minDate: string;
  maxDate: string;
  teams: { id: string; name: string }[];
  /** Sections the admin staffs for every day (the Kitchen): their people have no team, only a shift. */
  fixed: FixedTeamView[];
  /** Shifts in use, plus archived ones already on this day. */
  shifts: WorkShift[];
  staff: StaffMember[];
  initialTeams: Record<string, string[]>;
  initialShifts: Record<string, RosterEntry>;
};

type Filter = "all" | "unset" | string;

/** One row per person: tap a team and a shift. Each tap saves on its own. */
export function RosterBoard({ today, date, minDate, maxDate, teams, fixed, shifts, staff, initialTeams, initialShifts }: Props) {
  const router = useRouter();
  const [teamOf, setTeamOf] = useState<Record<string, string[]>>(initialTeams);
  const [shiftOf, setShiftOf] = useState<Record<string, RosterEntry | undefined>>(initialShifts);
  // Fresh data from the server (e.g. after Copy previous day) replaces what is shown.
  const [seen, setSeen] = useState({ initialTeams, initialShifts });
  if (seen.initialTeams !== initialTeams || seen.initialShifts !== initialShifts) {
    setSeen({ initialTeams, initialShifts });
    setTeamOf(initialTeams);
    setShiftOf(initialShifts);
  }
  const [saving, setSaving] = useState<Record<string, number>>({});
  const [copying, startCopy] = useTransition();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const go = (d: string) => router.push(`/admin/roster?date=${d}`);
  const pending = Object.values(saving).some((n) => n > 0);
  // Warn before closing the page while a tap is still saving.
  useEffect(() => {
    if (!pending) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [pending]);

  // Saves for one person run one after another, so quick taps are stored in the order they were made.
  const queues = useRef(new Map<string, Promise<unknown>>());

  /** Optimistic save: show the change at once, undo it if the server refuses. */
  async function save(id: string, apply: () => void, undo: () => void, call: () => Promise<{ ok: boolean; error?: string } | null>) {
    apply();
    setSaving((s) => ({ ...s, [id]: (s[id] ?? 0) + 1 }));
    const run = (queues.current.get(id) ?? Promise.resolve()).then(() => call().catch(() => null));
    queues.current.set(id, run);
    const result = await run;
    setSaving((s) => ({ ...s, [id]: (s[id] ?? 1) - 1 }));
    if (!result?.ok) {
      undo();
      toast.error((result && "error" in result && result.error) || "Could not reach the server. Try again.");
    }
  }
  const tapTeam = (p: StaffMember, teamId: string) => {
    const before = teamOf[p.id] ?? [];
    const beforeShift = shiftOf[p.id];
    const on = before.includes(teamId);
    // Associates work in one team (tap switches); a TL may lead both (tap toggles).
    const next = p.role === "TL" ? (on ? before.filter((t) => t !== teamId) : [...before, teamId]) : on ? [] : [teamId];
    // Choosing a team ends a week off.
    const endsOff = next.length > 0 && beforeShift === WEEK_OFF;
    void save(
      p.id,
      () => {
        setTeamOf((t) => ({ ...t, [p.id]: next }));
        if (endsOff) setShiftOf((s) => ({ ...s, [p.id]: undefined }));
      },
      () => {
        setTeamOf((t) => ({ ...t, [p.id]: before }));
        if (endsOff) setShiftOf((s) => ({ ...s, [p.id]: beforeShift }));
      },
      () => setTeams({ businessDate: date, userId: p.id, teams: next }),
    );
  };
  const tapShift = (p: StaffMember, shift: RosterEntry) => {
    const before = shiftOf[p.id];
    const beforeTeams = teamOf[p.id] ?? [];
    const next = before === shift ? null : shift;
    // Week off clears the day's team.
    const clearsTeams = next === WEEK_OFF && beforeTeams.length > 0;
    void save(
      p.id,
      () => {
        setShiftOf((s) => ({ ...s, [p.id]: next ?? undefined }));
        if (clearsTeams) setTeamOf((t) => ({ ...t, [p.id]: [] }));
      },
      () => {
        setShiftOf((s) => ({ ...s, [p.id]: before }));
        if (clearsTeams) setTeamOf((t) => ({ ...t, [p.id]: beforeTeams }));
      },
      () => setShift({ businessDate: date, userId: p.id, shift: next }),
    );
  };

  const off = (p: StaffMember) => shiftOf[p.id] === WEEK_OFF;
  /** The every-day section (Kitchen) a person works in, if any: they need only a shift. */
  const fixedOf = new Map(fixed.flatMap((f) => f.members.map((id) => [id, f] as const)));
  const inTeam = (p: StaffMember, teamId: string) => !fixedOf.has(p.id) && (teamOf[p.id] ?? []).includes(teamId);
  const unset = (p: StaffMember) => !off(p) && !((fixedOf.has(p.id) || teamOf[p.id]?.length) && shiftOf[p.id]);
  const unsetCount = staff.filter(unset).length;
  const emptyDay = staff.every((p) => !teamOf[p.id]?.length && !shiftOf[p.id]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return staff
      .filter((p) => !q || p.fullName.toLowerCase().includes(q) || p.code.includes(q))
      .filter((p) =>
        filter === "all"
          ? true
          : filter === "unset"
            ? unset(p)
            : filter === WEEK_OFF
              ? off(p)
              : filter.startsWith("fixed:")
                ? fixedOf.get(p.id)?.id === filter.slice(6)
                : inTeam(p, filter),
      )
      .sort((a, b) => (a.role === b.role ? a.fullName.localeCompare(b.fullName) : a.role === "TL" ? -1 : 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `unset` and `inTeam` read teamOf/shiftOf/fixed
  }, [staff, query, filter, teamOf, shiftOf, fixed]);

  const copy = () =>
    startCopy(async () => {
      const result = await copyRoster({ businessDate: date }).catch(() => null);
      if (!result) return void toast.error("Could not reach the server. Try again.");
      if (!result.ok) return void toast.error(result.error);
      const { copied } = result.data!;
      toast.success(`Filled ${copied} ${copied === 1 ? "person" : "people"} from their last working day. Mark today's week offs.`);
      router.refresh();
    });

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
        <Button variant={emptyDay ? "default" : "outline"} disabled={copying || unsetCount === 0} onClick={copy}>
          {copying ? <Loader2 className="animate-spin" /> : <CopyPlus />} Copy previous day
        </Button>
      </div>

      {fixed.map((f) => (
        <FixedStaffCard key={f.id} team={f} staff={staff} />
      ))}

      {emptyDay && staff.length > 0 && (
        <p className="rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-sm">
          Nothing set for this day yet. <b>Copy previous day</b> fills everyone in one tap (each person&apos;s last working day) — then mark
          week offs and change only who moves.
        </p>
      )}

      {/* Totals per team and shift; tap to filter. */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {[
          { key: "all", label: `Everyone · ${staff.length}` },
          ...teams.map((t) => {
            const people = staff.filter((p) => inTeam(p, t.id));
            const by = shifts.map((s) => `${s.shortName} ${people.filter((p) => shiftOf[p.id] === s.id).length}`).join(" · ");
            return { key: t.id, label: `${t.name} · ${people.length} (${by})` };
          }),
          ...fixed.map((f) => {
            const people = staff.filter((p) => fixedOf.get(p.id)?.id === f.id && !off(p));
            const by = shifts.map((s) => `${s.shortName} ${people.filter((p) => shiftOf[p.id] === s.id).length}`).join(" · ");
            return { key: `fixed:${f.id}`, label: `${f.name} · ${people.length} (${by})` };
          }),
          { key: WEEK_OFF, label: `Week off · ${staff.filter(off).length}` },
          { key: "unset", label: `Not set · ${unsetCount}` },
        ].map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            data-testid={f.key === "unset" ? "roster-unset" : undefined}
            className={cn(
              "h-8 rounded-full border px-3 text-xs font-medium",
              filter === f.key ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted",
              f.key === "unset" && unsetCount > 0 && filter !== f.key && "border-warning/50 text-warning",
            )}
          >
            {f.label}
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find staff" className="h-8 pl-8" aria-label="Find staff" />
        </div>
      </div>

      {staff.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">No staff yet. Add them in Admin → Staff.</p>
      ) : (
        <ul className="divide-y rounded-2xl border bg-card">
          {shown.map((p) => (
            <li key={p.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 sm:px-4", off(p) && "bg-destructive/5")}>
              <span className="flex min-w-0 flex-1 basis-40 items-center gap-1.5 font-medium">
                <span className="truncate">{p.fullName}</span>
                {p.role === "TL" && <span className="rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
                {(saving[p.id] ?? 0) > 0 && <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
              </span>
              {fixedOf.has(p.id) ? (
                <span
                  className={cn(
                    "flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-primary/40 px-3 text-sm text-primary",
                    off(p) && "opacity-40",
                  )}
                  title={`Works in the ${fixedOf.get(p.id)!.name} every day (change it in ${fixedOf.get(p.id)!.name} staff above)`}
                  data-testid="roster-fixed"
                >
                  <ChefHat className="size-4" aria-hidden /> {fixedOf.get(p.id)!.name} · every day
                </span>
              ) : (
                <div role="group" aria-label={`${p.fullName} team`} className="flex gap-1">
                  {teams.map((t) => {
                    const on = (teamOf[p.id] ?? []).includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role={p.role === "TL" ? "checkbox" : "radio"}
                        aria-checked={on}
                        onClick={() => tapTeam(p, t.id)}
                        className={cn(
                          "h-9 min-w-16 rounded-lg border px-3 text-sm",
                          on ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted",
                          off(p) && "opacity-40",
                        )}
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <div role="radiogroup" aria-label={`${p.fullName} shift`} className="flex flex-wrap gap-1">
                {shifts.map((s) => {
                  const on = shiftOf[p.id] === s.id;
                  // An archived shift is shown only for the people already on it.
                  if (!s.isActive && !on) return null;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      title={`${s.name}: ${shiftHours(s)}${s.isActive ? "" : " (archived)"}`}
                      onClick={() => tapShift(p, s.id)}
                      className={cn(
                        "flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm",
                        on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                      )}
                    >
                      <span className={cn("size-2 shrink-0 rounded-full", colorOf(s.color).dot)} aria-hidden />
                      {s.name}
                    </button>
                  );
                })}
                <button
                  type="button"
                  role="radio"
                  aria-checked={off(p)}
                  onClick={() => tapShift(p, WEEK_OFF)}
                  className={cn(
                    "h-9 rounded-lg border px-3 text-sm",
                    off(p) ? "border-destructive bg-destructive/20 text-destructive" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  Week off
                </button>
              </div>
            </li>
          ))}
          {shown.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No one here.</li>}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        A TL can be in both teams (a common TL) when there is no second TL. Week off takes the person out of their team for the day. Tap a
        selected option again to clear it.
      </p>
    </div>
  );
}
