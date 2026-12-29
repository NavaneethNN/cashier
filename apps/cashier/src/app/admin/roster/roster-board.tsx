"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, CopyPlus, LayoutList, Loader2, Pin, Search, Table2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { copyRoster, removePermanent, setShift, setTeams } from "@/actions/roster";
import { EditOnly, usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";
import { displayName, effectiveSections, isPermanentSection, nextSections, type RosterPerson, sectionTone, sharedNames, whoWhere } from "@/lib/roster";
import { colorOf, type RosterEntry, shiftHours, WEEK_OFF, type WorkShift } from "@/lib/shifts";
import { DayNav, Segmented } from "@/components/day-nav";
import { startNavigationProgress } from "@/components/navigation-progress";
import { ScrollPanel } from "@/components/scroll-panel";
import { StickyBar } from "@/components/sticky-bar";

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
  const { canEdit } = usePermit();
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
  const table = useMemo(
    () =>
      whoWhere(
        staff,
        sections.map((s) => s.id),
        shifts,
        teamOf,
        shiftOf,
      ),
    [staff, sections, shifts, teamOf, shiftOf],
  );
  const tableShifts = shifts.filter((s) => s.isActive || table.shiftTotals[s.id] > 0);
  const anyNoShift = table.rows.some((r) => r.noShift.length > 0);
  const incompleteCount = staff.filter(incomplete).length;
  const doneCount = staff.length - incompleteCount;
  const emptyDay = staff.every((p) => !dayTeamOf[p.id]?.length && !shiftOf[p.id]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return staff
      .filter((p) => !q || p.fullName.toLowerCase().includes(q) || p.code.includes(q))
      .filter((p) => (filter === "all" ? true : filter === "unset" ? incomplete(p) : filter === WEEK_OFF ? off(p) : (teamOf[p.id] ?? []).includes(filter)))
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

  const filters = [
    { key: "all", label: "Everyone", n: staff.length, dot: null as string | null },
    ...sections.map((s) => ({
      key: s.id,
      label: s.name,
      n: staff.filter((p) => (teamOf[p.id] ?? []).includes(s.id)).length,
      dot: sectionTone(s.slug).dot,
    })),
    { key: WEEK_OFF, label: "Week off", n: table.weekOff.length, dot: null },
    { key: "unset", label: "Needs attention", n: incompleteCount, dot: null },
  ];
  const activeShifts = shifts.filter((s) => s.isActive);

  return (
    <div className="space-y-4">
      <StickyBar testId="roster-bar">
        {/* Day, progress, save state and Copy previous day. */}
        <div className="flex flex-wrap items-center gap-2">
          <DayNav date={date} today={today} min={minDate} max={maxDate} go={go} tomorrow className="mr-auto" />
          <div className="flex h-9 items-center gap-2.5 rounded-lg border bg-card px-3 shadow-xs" data-testid="roster-progress">
            <span className="text-sm whitespace-nowrap">
              <b className="tabular-nums">{doneCount}</b>
              <span className="text-muted-foreground tabular-nums">/{staff.length} set</span>
            </span>
            <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-muted sm:block">
              <span
                className="block h-full rounded-full bg-primary transition-all"
                style={{ width: `${staff.length ? (doneCount / staff.length) * 100 : 0}%` }}
              />
            </span>
            <span
              className={cn("flex items-center gap-1 border-l pl-2.5 text-xs whitespace-nowrap text-muted-foreground", !canEdit && "hidden")}
              aria-live="polite"
            >
              {pending ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" /> Saving
                </>
              ) : (
                <>
                  <Check className="size-3.5 text-success" /> Saved
                </>
              )}
            </span>
          </div>
          <EditOnly>
            <Button
              variant={emptyDay ? "default" : "outline"}
              disabled={copying || incompleteCount === 0}
              onClick={copy}
              data-testid="roster-copy"
              className="h-9"
            >
              {copying ? <Loader2 className="animate-spin" /> : <CopyPlus />} <span className="hidden sm:inline">Copy previous day</span>
              <span className="sm:hidden">Copy</span>
            </Button>
          </EditOnly>
        </div>

        {/* Phones: one panel at a time. */}
        <Segmented
          label="Panel"
          value={view}
          onChange={setView}
          className="mt-2.5 w-full sm:w-80 2xl:hidden"
          options={[
            {
              value: "set" as const,
              label: (
                <>
                  <LayoutList className="size-4" /> {canEdit ? "Assign" : "People"}
                </>
              ),
            },
            {
              value: "table" as const,
              label: (
                <>
                  <Table2 className="size-4" /> Who&apos;s where
                </>
              ),
            },
          ]}
        />

        {/* Show: everyone, one section, week off or who still needs something; and find. */}
        <div className={cn("mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center", view !== "set" && "hidden 2xl:flex")}>
          <div className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Show">
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                data-testid={f.key === "unset" ? "roster-unset" : undefined}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors",
                  filter === f.key
                    ? "border-foreground/80 bg-foreground text-background"
                    : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                  f.key === "unset" && f.n > 0 && filter !== f.key && "border-warning/50 text-warning",
                )}
              >
                {f.dot && <span className={cn("size-2 rounded-full", f.dot)} aria-hidden />}
                {f.key === "unset" && f.n > 0 && <AlertTriangle className="size-3" aria-hidden />}
                {f.label}
                <span className="tabular-nums opacity-60">{f.n}</span>
              </button>
            ))}
          </div>
          <div className="relative sm:ml-auto sm:w-56 sm:shrink-0">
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
      </StickyBar>

      {emptyDay && staff.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          <span className="font-medium">No assignments for this day yet.</span>
          {canEdit && <span className="text-muted-foreground">Copy previous day fills in everyone from their last working day.</span>}
        </p>
      )}

      <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_20rem]">
        {/* ------------- the roster rows ------------- */}
        <div className={cn("min-w-0", view !== "set" && "hidden 2xl:block")}>
          {staff.length === 0 ? (
            <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No staff yet. Add them in Admin → Staff.</p>
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card shadow-xs" data-scroll-frame>
              <ScrollPanel testId="roster-scroll">
                <div className="sticky top-0 z-10 hidden grid-cols-[minmax(8rem,1fr)_auto_auto] items-end gap-4 border-b bg-muted px-4 py-2 text-xs font-medium text-muted-foreground xl:grid">
                  <span>
                    Staff <span className="font-normal">· {shown.length}</span>
                  </span>
                  <span>Section</span>
                  <span className="flex flex-wrap gap-x-3">
                    <span>Shift</span>
                    {activeShifts.map((s) => (
                      <span key={s.id} className="font-normal">
                        {s.shortName} {shiftHours(s)}
                      </span>
                    ))}
                  </span>
                </div>
                <ul className="divide-y">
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
                          "grid scroll-mt-64 gap-x-4 gap-y-2 px-3 py-2.5 transition-colors sm:px-4 md:grid-cols-[minmax(8rem,1fr)_auto] md:items-center xl:grid-cols-[minmax(8rem,1fr)_auto_auto]",
                          isOff && "bg-muted/40",
                          flash === p.id && "bg-primary/10 ring-2 ring-primary ring-inset",
                        )}
                      >
                        {/* Who */}
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className={cn("truncate text-sm font-medium", isOff && "text-muted-foreground")}>{p.fullName}</span>
                            {p.role === "TL" && <span className="rounded bg-primary/15 px-1 text-[10px] font-bold text-primary">TL</span>}
                            {(saving[p.id] ?? 0) > 0 && <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
                            <span className="ml-auto font-mono text-xs text-muted-foreground md:hidden">{p.code}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            <span className="hidden font-mono md:inline">ID {p.code}</span>
                            {missing && (
                              <span className="inline-flex items-center gap-0.5 font-medium text-warning">
                                <AlertTriangle className="size-3" /> {missing}
                              </span>
                            )}
                            {isOff && <span className="font-medium text-destructive">Week off</span>}
                            {home && (
                              <span className="inline-flex flex-wrap items-center gap-x-1.5 text-emerald-700" data-testid="roster-permanent">
                                <Pin className="size-3" /> {home.name} every day
                                {!byDefault && mine[0] !== home.id && !isOff && <span className="text-muted-foreground">(moved for this day)</span>}
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => stopPermanent(p)}
                                    className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                    data-testid="roster-permanent-stop"
                                  >
                                    Stop
                                  </button>
                                )}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Section: one of the sections */}
                        <div
                          role="radiogroup"
                          aria-label={`${p.fullName} section`}
                          className={cn("grid gap-0.5 rounded-lg border bg-muted/60 p-0.5 md:flex md:justify-self-end", isOff && "opacity-50")}
                          style={{ gridTemplateColumns: `repeat(${sections.length}, minmax(0, 1fr))` }}
                        >
                          {sections.map((s) => {
                            const on = mine.includes(s.id);
                            const tone = sectionTone(s.slug);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                disabled={!canEdit}
                                onClick={() => tapSection(p, s.id)}
                                title={
                                  on && byDefault ? `${s.name} (permanent)` : isPermanentSection(s.slug) && !on ? `Assign to ${s.name} permanently` : s.name
                                }
                                className={cn(
                                  "flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md px-1.5 text-xs font-medium transition-colors md:px-2",
                                  on
                                    ? cn("border font-semibold shadow-sm", tone.soft, tone.chip)
                                    : "border border-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground",
                                )}
                              >
                                <span className={cn("hidden size-2 shrink-0 rounded-full sm:block", tone.dot, !on && "opacity-60")} aria-hidden />
                                <span className="truncate">{s.name}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Shift: one of the shifts, or week off */}
                        <div
                          role="radiogroup"
                          aria-label={`${p.fullName} shift`}
                          className="grid gap-0.5 rounded-lg border bg-muted/60 p-0.5 md:col-start-2 md:flex md:justify-self-end xl:col-start-auto"
                          style={{ gridTemplateColumns: `repeat(${shifts.filter((s) => s.isActive || shift === s.id).length + 1}, minmax(0, 1fr))` }}
                        >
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
                                disabled={!canEdit}
                                onClick={() => tapShift(p, s.id)}
                                className={cn(
                                  "flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md px-1.5 text-xs font-medium transition-colors md:px-2",
                                  on
                                    ? "border border-primary/30 bg-primary/10 font-semibold text-primary shadow-sm"
                                    : "border border-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground",
                                )}
                              >
                                <span className={cn("size-2 shrink-0 rounded-full", colorOf(s.color).dot, !on && "opacity-60")} aria-hidden />
                                <span className="truncate">{s.name}</span>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            role="radio"
                            aria-checked={isOff}
                            disabled={!canEdit}
                            onClick={() => tapShift(p, WEEK_OFF)}
                            title="Week off"
                            className={cn(
                              "flex h-8 min-w-0 items-center justify-center rounded-md px-1.5 text-xs font-medium transition-colors md:px-2",
                              isOff
                                ? "border border-destructive/30 bg-destructive/10 font-semibold text-destructive shadow-sm"
                                : "border border-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground",
                            )}
                          >
                            Off
                          </button>
                        </div>
                      </li>
                    );
                  })}
                  {shown.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No one here.</li>}
                </ul>
              </ScrollPanel>
            </div>
          )}
        </div>

        {/* ------------- who is where ------------- */}
        <aside className={cn("min-w-0 2xl:sticky 2xl:top-36", view !== "table" && "hidden 2xl:block")} aria-label="Who is where">
          <div className="overflow-hidden rounded-xl border bg-card shadow-xs 2xl:max-h-[calc(100dvh-10rem)] 2xl:overflow-y-auto">
            <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
              <h2 className="text-sm font-semibold">Who&apos;s where</h2>
              <span className="text-xs text-muted-foreground">Tap a name to open it</span>
            </div>
            <div data-testid="who-where" className="grid md:grid-cols-2 2xl:grid-cols-1">
              {table.rows.map((row) => {
                const s = sectionById.get(row.sectionId)!;
                const tone = sectionTone(s.slug);
                return (
                  <section key={row.sectionId} className="border-b px-3 py-2.5 md:odd:border-r 2xl:odd:border-r-0" data-testid={`who-where-${s.slug}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setFilter(s.id);
                        setView("set");
                      }}
                      className="mb-1.5 flex w-full items-center gap-2 text-left text-sm font-medium hover:underline"
                    >
                      <span className={cn("size-2.5 rounded-full", tone.dot)} aria-hidden />
                      {s.name}
                      <span className={cn("ml-auto text-xs font-normal", row.total === 0 ? "text-warning" : "text-muted-foreground")}>
                        {row.total === 0 ? "No one" : `${row.total} ${row.total === 1 ? "person" : "people"}`}
                      </span>
                    </button>
                    {row.total > 0 && (
                      <dl className="space-y-1 text-sm">
                        {tableShifts.map((sh) =>
                          (row.byShift[sh.id] ?? []).length === 0 ? null : (
                            <div key={sh.id} className="grid grid-cols-[4.5rem_1fr] gap-2">
                              <dt className="flex items-center gap-1.5 pt-0.5 text-xs text-muted-foreground">
                                <span className={cn("size-1.5 rounded-full", colorOf(sh.color).dot)} aria-hidden />
                                {sh.name}
                              </dt>
                              <dd>
                                <Names people={row.byShift[sh.id] ?? []} name={name} onPick={jumpTo} />
                              </dd>
                            </div>
                          ),
                        )}
                        {row.noShift.length > 0 && (
                          <div className="grid grid-cols-[4.5rem_1fr] gap-2">
                            <dt className="pt-0.5 text-xs text-warning">No shift</dt>
                            <dd>
                              <Names people={row.noShift} name={name} onPick={jumpTo} warn />
                            </dd>
                          </div>
                        )}
                      </dl>
                    )}
                  </section>
                );
              })}
            </div>
            <div className="space-y-2.5 border-t bg-muted/30 px-3 py-3 text-sm">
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
          <p className="mt-2 px-1 text-xs text-muted-foreground">
            Shift totals: {tableShifts.map((s) => `${s.name} ${table.shiftTotals[s.id]}`).join(" · ")}
            {anyNoShift ? " · some have no shift" : ""}
          </p>
        </aside>
      </div>
    </div>
  );
}

function Names({ people, name, onPick, warn }: { people: RosterPerson[]; name: (p: RosterPerson) => string; onPick: (id: string) => void; warn?: boolean }) {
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
