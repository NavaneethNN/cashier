"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronLeft, ChevronRight, CopyPlus, LayoutList, Loader2, Pin, Search, Table2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { copyRoster, removePermanent, setShift, setTeams } from "@/actions/roster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDays, formatDateLong } from "@/lib/dates";
import { displayName, effectiveSections, isPermanentSection, nextSections, type RosterPerson, sectionTone, sharedNames, whoWhere } from "@/lib/roster";
import { colorOf, type RosterEntry, shiftHours, WEEK_OFF, type WorkShift } from "@/lib/shifts";
import { startNavigationProgress } from "@/components/navigation-progress";

type Section = { id: string; slug: string; name: string };

type Props = {
  today: string;
  date: string;
  minDate: string;
  maxDate: string;
  /** The sections offered, in roster order (Lobby, Lounge, Gold, Kitchen). */
  sections: Section[];
  /** Shifts in use, plus archived ones already on this day. */
  shifts: WorkShift[];
  staff: RosterPerson[];
  initialTeams: Record<string, string[]>;
  initialShifts: Record<string, RosterEntry>;
  /** Permanent Kitchen staff: user id → their permanent section id(s). In the Kitchen every day unless the day says otherwise. */
  initialPermanent: Record<string, string[]>;
};

/** "all", "unset" (something missing), WEEK_OFF, or a section id. */
type Filter = string;

/**
 * The daily roster: one row per person (tap a section and a shift, or Week off; each tap saves),
 * and beside it the who-is-where table (sections × shifts) that updates with every tap.
 */
export function RosterBoard({ today, date, minDate, maxDate, sections, shifts, staff, initialTeams, initialShifts, initialPermanent }: Props) {
  const router = useRouter();
  const [dayTeamOf, setTeamOf] = useState<Record<string, string[]>>(initialTeams);
  const [shiftOf, setShiftOf] = useState<Record<string, RosterEntry | undefined>>(initialShifts);
  const [permanent, setPermanent] = useState<Record<string, string[]>>(initialPermanent);
  // Fresh data from the server (e.g. after Copy previous day) replaces what is shown.
  const [seen, setSeen] = useState({ initialTeams, initialShifts, initialPermanent });
  if (seen.initialTeams !== initialTeams || seen.initialShifts !== initialShifts || seen.initialPermanent !== initialPermanent) {
    setSeen({ initialTeams, initialShifts, initialPermanent });
    setTeamOf(initialTeams);
    setShiftOf(initialShifts);
    setPermanent(initialPermanent);
  }
  // What each person's section is on this day: the day's own, or the permanent Kitchen when nothing is set.
  const effective = useMemo(
    () => Object.fromEntries(staff.map((p) => [p.id, effectiveSections(dayTeamOf[p.id], shiftOf[p.id] === WEEK_OFF, permanent[p.id])])),
    [staff, dayTeamOf, shiftOf, permanent],
  );
  const teamOf = useMemo(() => Object.fromEntries(Object.entries(effective).map(([id, e]) => [id, e.sections])), [effective]);
  const [saving, setSaving] = useState<Record<string, number>>({});
  const [copying, startCopy] = useTransition();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  /** Phones show one panel at a time. */
  const [view, setView] = useState<"set" | "table">("set");
  const [flash, setFlash] = useState<string | null>(null);
  const go = (d: string) => {
    startNavigationProgress();
    router.push(`/admin/roster?date=${d}`);
  };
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
  const tapSection = (p: RosterPerson, sectionId: string) => {
    const before = dayTeamOf[p.id] ?? [];
    const beforeShift = shiftOf[p.id];
    const beforePermanent = permanent[p.id];
    // One section at a time: a tap switches it (tapping the one shown clears the day's choice).
    const next = nextSections(teamOf[p.id] ?? [], sectionId);
    // Choosing a section ends a week off; choosing the Kitchen makes them permanent Kitchen staff.
    const endsOff = next.length > 0 && beforeShift === WEEK_OFF;
    const kitchen = next.length === 1 && isPermanentSection(sectionById.get(next[0])?.slug ?? "");
    void save(
      p.id,
      () => {
        setTeamOf((t) => ({ ...t, [p.id]: next }));
        if (endsOff) setShiftOf((s) => ({ ...s, [p.id]: undefined }));
        if (kitchen) setPermanent((m) => ({ ...m, [p.id]: next }));
      },
      () => {
        setTeamOf((t) => ({ ...t, [p.id]: before }));
        if (endsOff) setShiftOf((s) => ({ ...s, [p.id]: beforeShift }));
        if (kitchen) setPermanent((m) => ({ ...m, [p.id]: beforePermanent ?? [] }));
      },
      () => setTeams({ businessDate: date, userId: p.id, teams: next }),
    );
  };
  const stopPermanent = (p: RosterPerson) => {
    const before = permanent[p.id];
    void save(
      p.id,
      () => setPermanent((m) => ({ ...m, [p.id]: [] })),
      () => setPermanent((m) => ({ ...m, [p.id]: before ?? [] })),
      () => removePermanent({ userId: p.id }),
    );
  };
  const tapShift = (p: RosterPerson, shift: RosterEntry) => {
    const before = shiftOf[p.id];
    const beforeTeams = dayTeamOf[p.id] ?? [];
    const next = before === shift ? null : shift;
    // Week off clears the day's section.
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

  const shared = useMemo(() => sharedNames(staff), [staff]);
  const name = (p: RosterPerson) => displayName(p, shared);
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const off = (p: RosterPerson) => shiftOf[p.id] === WEEK_OFF;
  /** Something is missing: no section or no shift (week off is complete). */
  const incomplete = (p: RosterPerson) => !off(p) && !((teamOf[p.id] ?? []).length > 0 && shiftOf[p.id]);
  const table = useMemo(() => whoWhere(staff, sections.map((s) => s.id), shifts, teamOf, shiftOf), [staff, sections, shifts, teamOf, shiftOf]);
  const tableShifts = shifts.filter((s) => s.isActive || table.shiftTotals[s.id] > 0);
  const anyNoShift = table.rows.some((r) => r.noShift.length > 0);
  const incompleteCount = staff.filter(incomplete).length;
  const doneCount = staff.length - incompleteCount;
  const emptyDay = staff.every((p) => !dayTeamOf[p.id]?.length && !shiftOf[p.id]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return staff
      .filter((p) => !q || p.fullName.toLowerCase().includes(q) || p.code.includes(q))
      .filter((p) =>
        filter === "all" ? true : filter === "unset" ? incomplete(p) : filter === WEEK_OFF ? off(p) : (teamOf[p.id] ?? []).includes(filter),
      )
      .sort((a, b) => (a.role === b.role ? a.fullName.localeCompare(b.fullName) : a.role === "TL" ? -1 : 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `incomplete` and `off` read teamOf/shiftOf
  }, [staff, query, filter, teamOf, shiftOf]);

  /** From the table: show the person's row and highlight it. */
  const jumpTo = (id: string) => {
    setFilter("all");
    setQuery("");
    setView("set");
    setFlash(id);
    requestAnimationFrame(() => document.getElementById(`roster-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1800);
    return () => clearTimeout(t);
  }, [flash]);

  const copy = () =>
    startCopy(async () => {
      const result = await copyRoster({ businessDate: date }).catch(() => null);
      if (!result) return void toast.error("Could not reach the server. Try again.");
      if (!result.ok) return void toast.error(result.error);
      const { copied } = result.data!;
      toast.success(`${copied} ${copied === 1 ? "person" : "people"} copied from their last working day`);
      router.refresh();
    });

  const dayLabel = date === today ? "Today" : date === addDays(today, 1) ? "Tomorrow" : date === addDays(today, -1) ? "Yesterday" : null;

  return (
    <div className="space-y-4">
      {/* Day, progress and Copy previous day. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous day" disabled={date <= minDate} onClick={() => go(addDays(date, -1))}>
            <ChevronLeft />
          </Button>
          <div className="min-w-0 px-1">
            <p className="leading-tight font-semibold">{formatDateLong(date)}</p>
            {dayLabel && <p className="text-xs text-muted-foreground">{dayLabel}</p>}
          </div>
          <Button variant="ghost" size="icon" aria-label="Next day" disabled={date >= maxDate} onClick={() => go(addDays(date, 1))}>
            <ChevronRight />
          </Button>
        </div>
        <div className="flex items-center gap-1 rounded-xl border bg-card p-1">
          {[
            { d: today, label: "Today" },
            { d: addDays(today, 1), label: "Tomorrow" },
          ].map((c) => (
            <button
              key={c.d}
              type="button"
              onClick={() => go(c.d)}
              aria-current={date === c.d ? "date" : undefined}
              className={cn(
                "h-8 rounded-lg px-3 text-sm font-medium",
                date === c.d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {c.label}
            </button>
          ))}
          <input
            type="date"
            aria-label="Pick a date"
            className="h-8 rounded-lg bg-transparent px-2 text-sm"
            value={date}
            min={minDate}
            max={maxDate}
            onChange={(e) => e.target.value && go(e.target.value)}
          />
        </div>
        <Button variant={emptyDay ? "default" : "outline"} disabled={copying || incompleteCount === 0} onClick={copy} data-testid="roster-copy">
          {copying ? <Loader2 className="animate-spin" /> : <CopyPlus />} Copy previous day
        </Button>
      </div>

      <div className="space-y-1.5" data-testid="roster-progress">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            <b>{doneCount}</b> of {staff.length} set
            {pending && (
              <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> Saving
              </span>
            )}
          </span>
          {incompleteCount > 0 ? (
            <button type="button" className="text-xs font-medium text-warning hover:underline" onClick={() => setFilter("unset")}>
              {incompleteCount} still {incompleteCount === 1 ? "needs" : "need"} a section or shift
            </button>
          ) : (
            staff.length > 0 && <span className="text-xs font-medium text-success">All assigned</span>
          )}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${staff.length ? (doneCount / staff.length) * 100 : 0}%` }} />
        </div>
      </div>

      {emptyDay && staff.length > 0 && (
        <p className="rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-sm">
          No assignments for this day.
        </p>
      )}

      {/* Phones: one panel at a time. */}
      <div className="grid grid-cols-2 gap-1 rounded-xl border bg-card p-1 xl:hidden" role="tablist">
        {[
          { key: "set" as const, label: "Allocate", icon: LayoutList },
          { key: "table" as const, label: "Who's where", icon: Table2 },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={view === t.key}
            onClick={() => setView(t.key)}
            className={cn(
              "flex h-9 items-center justify-center gap-1.5 rounded-lg text-sm font-medium",
              view === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
            )}
          >
            <t.icon className="size-4" /> {t.label}
          </button>
        ))}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,30rem)]">
        {/* ------------- the roster rows ------------- */}
        <div className={cn("min-w-0 space-y-3", view !== "set" && "hidden xl:block")}>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
            {[
              { key: "all", label: "Everyone", n: staff.length, dot: null as string | null },
              ...sections.map((s) => ({
                key: s.id,
                label: s.name,
                n: staff.filter((p) => (teamOf[p.id] ?? []).includes(s.id)).length,
                dot: sectionTone(s.slug).dot,
              })),
              { key: WEEK_OFF, label: "Week off", n: table.weekOff.length, dot: null },
              { key: "unset", label: "Not complete", n: incompleteCount, dot: null },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                data-testid={f.key === "unset" ? "roster-unset" : undefined}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium",
                  filter === f.key ? "border-primary bg-primary/15 text-primary" : "bg-card text-muted-foreground hover:bg-muted",
                  f.key === "unset" && incompleteCount > 0 && filter !== f.key && "border-warning/50 text-warning",
                )}
              >
                {f.dot && <span className={cn("size-2 rounded-full", f.dot)} aria-hidden />}
                {f.label} <span className="tabular-nums opacity-70">{f.n}</span>
              </button>
            ))}
            <div className="relative w-full sm:ml-auto sm:w-52">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find name or Staff ID"
                className="h-8 pr-8 pl-8"
                aria-label="Find staff"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          </div>

          {staff.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">No staff yet. Add them in Admin → Staff.</p>
          ) : (
            <ul className="divide-y rounded-2xl border bg-card">
              {shown.map((p) => {
                const mine = teamOf[p.id] ?? [];
                const byDefault = effective[p.id]?.byDefault ?? false;
                const shift = shiftOf[p.id];
                const isOff = off(p);
                const home = (permanent[p.id] ?? []).map((id) => sectionById.get(id)).find(Boolean);
                const missing = isOff ? null : mine.length === 0 && !shift ? "Not set" : mine.length === 0 ? "No section" : !shift ? "No shift" : null;
                return (
                  <li
                    key={p.id}
                    id={`roster-${p.id}`}
                    data-testid="roster-row"
                    className={cn(
                      "grid scroll-mt-24 gap-2 px-3 py-3 transition-colors sm:px-4 2xl:grid-cols-[minmax(9rem,12rem)_1fr]",
                      isOff && "bg-destructive/5",
                      flash === p.id && "bg-primary/15 ring-2 ring-primary ring-inset",
                    )}
                  >
                    <div className="flex min-w-0 items-start gap-2 2xl:flex-col 2xl:gap-0.5">
                      <span className="flex min-w-0 flex-1 items-center gap-1.5 font-medium 2xl:flex-none">
                        <span className="truncate">{p.fullName}</span>
                        {p.role === "TL" && <span className="rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
                        {(saving[p.id] ?? 0) > 0 && <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono">ID {p.code}</span>
                        {missing && (
                          <span className="inline-flex items-center gap-0.5 font-medium text-warning">
                            <AlertTriangle className="size-3" /> {missing}
                          </span>
                        )}
                      </span>
                      {home && (
                        <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-emerald-700" data-testid="roster-permanent">
                          <Pin className="size-3" /> {home.name} every day
                          {!byDefault && mine[0] !== home.id && !isOff && <span className="text-muted-foreground">(moved for this day)</span>}
                          <button
                            type="button"
                            onClick={() => stopPermanent(p)}
                            className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                            data-testid="roster-permanent-stop"
                          >
                            Stop
                          </button>
                        </span>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div role="group" aria-label={`${p.fullName} section`} className="flex flex-wrap gap-1">
                        {sections.map((s) => {
                          const on = mine.includes(s.id);
                          const tone = sectionTone(s.slug);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              onClick={() => tapSection(p, s.id)}
                              title={
                                on && byDefault
                                  ? `${s.name} (permanent)`
                                  : isPermanentSection(s.slug) && !on
                                    ? `Assign to ${s.name} permanently`
                                    : undefined
                              }
                              className={cn(
                                "flex h-9 min-w-[4.5rem] items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors",
                                on ? tone.on : cn("bg-card hover:bg-muted", tone.chip),
                                isOff && "opacity-40",
                              )}
                            >
                              {!on && <span className={cn("size-2 rounded-full", tone.dot)} aria-hidden />}
                              {s.name}
                            </button>
                          );
                        })}
                      </div>
                      <div role="radiogroup" aria-label={`${p.fullName} shift`} className="flex flex-wrap gap-1">
                        {shifts.map((s) => {
                          const on = shift === s.id;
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
                                on ? "border-foreground/70 bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted",
                              )}
                            >
                              <span className={cn("size-2 shrink-0 rounded-full", colorOf(s.color).dot)} aria-hidden />
                              {s.name}
                              <span className={cn("hidden text-xs sm:inline", on ? "opacity-70" : "opacity-60")}>{shiftHours(s)}</span>
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          role="radio"
                          aria-checked={isOff}
                          onClick={() => tapShift(p, WEEK_OFF)}
                          className={cn(
                            "h-9 rounded-lg border px-3 text-sm",
                            isOff ? "border-destructive bg-destructive text-white" : "bg-card text-muted-foreground hover:bg-muted",
                          )}
                        >
                          Week off
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
              {shown.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No one here.</li>}
            </ul>
          )}
        </div>

        {/* ------------- who is where ------------- */}
        <aside className={cn("min-w-0 xl:sticky xl:top-4", view !== "table" && "hidden xl:block")} aria-label="Who is where">
          <div className="overflow-hidden rounded-2xl border bg-card xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto">
            <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
              <h2 className="font-semibold">Who&apos;s where</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm" data-testid="who-where">
                <thead>
                  <tr className="bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="sticky left-0 z-10 bg-muted px-2.5 py-2 font-medium">Section</th>
                    {tableShifts.map((s) => (
                      <th key={s.id} className="min-w-[7rem] px-2 py-2 font-medium">
                        <span className="flex items-center gap-1.5 text-foreground">
                          <span className={cn("size-2 rounded-full", colorOf(s.color).dot)} aria-hidden />
                          {s.name}
                          <span className="text-muted-foreground tabular-nums">{table.shiftTotals[s.id]}</span>
                        </span>
                        <span className="font-normal">{shiftHours(s)}</span>
                      </th>
                    ))}
                    {anyNoShift && <th className="min-w-[6rem] px-2 py-2 font-medium text-warning">No shift</th>}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => {
                    const s = sectionById.get(row.sectionId)!;
                    const tone = sectionTone(s.slug);
                    return (
                      <tr key={row.sectionId} className="border-t align-top" data-testid={`who-where-${s.slug}`}>
                        <th scope="row" className={cn("sticky left-0 z-10 border-r px-2.5 py-2 text-left font-medium", tone.soft)}>
                          <button
                            type="button"
                            onClick={() => {
                              setFilter(s.id);
                              setView("set");
                            }}
                            className="flex items-center gap-1.5 hover:underline"
                          >
                            <span className={cn("size-2.5 rounded-full", tone.dot)} aria-hidden />
                            {s.name}
                          </button>
                          <span className={cn("text-xs font-normal", row.total === 0 ? "text-warning" : "text-muted-foreground")}>
                            {row.total === 0 ? "No one" : `${row.total} ${row.total === 1 ? "person" : "people"}`}
                          </span>
                        </th>
                        {tableShifts.map((sh) => (
                          <td key={sh.id} className="px-2 py-2">
                            <Names people={row.byShift[sh.id] ?? []} name={name} onPick={jumpTo} />
                          </td>
                        ))}
                        {anyNoShift && (
                          <td className="px-2 py-2">
                            <Names people={row.noShift} name={name} onPick={jumpTo} warn />
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="space-y-2.5 border-t px-3 py-3 text-sm">
              {table.noSection.length > 0 && (
                <Group
                  label="On a shift, no section"
                  hint="they can't count anything"
                  people={table.noSection}
                  name={name}
                  onPick={jumpTo}
                  warn
                  tag={(p) => shiftById.get(shiftOf[p.id] ?? "")?.shortName}
                />
              )}
              {table.notSet.length > 0 && <Group label="Not set" people={table.notSet} name={name} onPick={jumpTo} warn />}
              <Group label="Week off" people={table.weekOff} name={name} onPick={jumpTo} empty="No one" />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Names({
  people,
  name,
  onPick,
  warn,
}: {
  people: RosterPerson[];
  name: (p: RosterPerson) => string;
  onPick: (id: string) => void;
  warn?: boolean;
}) {
  if (people.length === 0) return <span className="text-muted-foreground/60">–</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {people.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            onClick={() => onPick(p.id)}
            className={cn("max-w-full truncate rounded px-1 py-0.5 text-left hover:bg-muted", warn && "text-warning")}
            title={`${p.fullName} · ID ${p.code}`}
          >
            {name(p)}
            {p.role === "TL" && <span className="ml-1 rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Group({
  label,
  hint,
  people,
  name,
  onPick,
  warn,
  empty,
  tag,
}: {
  label: string;
  hint?: string;
  people: RosterPerson[];
  name: (p: RosterPerson) => string;
  onPick: (id: string) => void;
  warn?: boolean;
  empty?: string;
  tag?: (p: RosterPerson) => string | undefined;
}) {
  return (
    <div>
      <p className={cn("text-xs font-medium", warn ? "text-warning" : "text-muted-foreground")}>
        {label} · {people.length}
        {hint && <span className="font-normal">, {hint}</span>}
      </p>
      {people.length === 0 ? (
        <p className="text-xs text-muted-foreground/70">{empty}</p>
      ) : (
        <div className="mt-1 flex flex-wrap gap-1">
          {people.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onPick(p.id)}
              className={cn("inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs hover:bg-muted", warn && "border-warning/50")}
            >
              {name(p)}
              {tag?.(p) && <span className="text-muted-foreground">· {tag(p)}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
