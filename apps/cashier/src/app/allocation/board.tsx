"use client";

import { createContext, use, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  ChefHat,
  Check,
  CircleSlash,
  Cloud,
  CloudOff,
  Copy,
  Download,
  LayoutTemplate,
  Loader2,
  MousePointerClick,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Lock,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { saveAllocation } from "@/actions/allocation";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Input } from "@kg/ui/input";
import {
  addToZone,
  type AllocationData,
  BOX_OFFICE,
  defaultAllocation,
  getZone,
  type GridRow,
  LABEL_MAX,
  MAX_DUTIES,
  MAX_ROWS,
  MAX_SIZE,
  removeFromZone,
  rowShifts,
  placedPeople,
  rowSize,
  type SectionRef,
  setZone,
  type SheetKind,
  sheetSectionIds,
  sheetSideSections,
  type StaffMember,
  type ZoneId,
  zonesOf,
  canFillRow,
  keepRowsOutside,
  OTHER_FILLERS,
  type RowScope,
} from "@/lib/allocation";
import { type Areas, AWAY, autoAllocate, checkRules, suggestAreas } from "@/lib/auto-allocation";
import { addDays, formatDate, formatDateLong } from "@kg/core/dates";
import { type Shift, SHIFTS, shiftInfo } from "@/lib/shifts";

type Props = {
  today: string;
  date: string;
  minDate: string;
  maxDate: string;
  /** The team whose sheet this is (Lobby or Gold). */
  sheet: { id: string; slug: string; name: string; kind: SheetKind };
  /** Team sheets this person may open. */
  tabs: { slug: string; name: string }[];
  initial: { data: AllocationData; version: string; updatedByName: string | null } | null;
  /** The team's latest earlier sheet (normally yesterday's). */
  previous: { businessDate: string; data: AllocationData } | null;
  /** The team's earlier sheets, newest first, for fair rotation. */
  history: { businessDate: string; data: AllocationData }[];
  /** The other team's sheet for the same day (a common TL works on both). */
  other: AllocationData | null;
  /** The team's active members. */
  members: StaffMember[];
  /** Members also in the other team (common TLs). */
  shared: string[];
  /** What everyone's shift for the day works as (Morning / Mid / Evening), set by the admin. */
  shifts: Record<string, Shift>;
  /** Everyone's shift as configured (name, tag, hours), for the tags. */
  shiftNames: Record<string, ShiftName>;
  sections: SectionRef[];
  /** Sections the admin staffs for every day (the Kitchen), shown read-only: who works there today (not on week off). */
  fixed: { id: string; name: string; people: string[] }[];
  /** Slots this person may fill: a Morning TL up to the Special Show Interval, an Evening TL from the Special Show Finishing. */
  rowScope: RowScope;
};

type SaveState = "idle" | "saving" | "saved" | "error";

/** Column colours, matching the PDF (Beginning & Finishing, Pass, Backup, then extras). */
const ROLE_TONES = [
  { head: "bg-[#1565C0] text-white", cell: "bg-[#1565C0]/12" },
  { head: "bg-[#2E7D32] text-white", cell: "bg-[#2E7D32]/12" },
  { head: "bg-[#E65100] text-white", cell: "bg-[#E65100]/12" },
  { head: "bg-[#6A1B9A] text-white", cell: "bg-[#6A1B9A]/12" },
  { head: "bg-[#00838F] text-white", cell: "bg-[#00838F]/12" },
  { head: "bg-[#AD1457] text-white", cell: "bg-[#AD1457]/12" },
];

const newId = () => crypto.randomUUID();

/** Keeps only people who are still active staff (copying an older day). */
function withActiveOnly(data: AllocationData, active: Set<string>, keepPeople: boolean): AllocationData {
  const keep = (ids: string[]) => (keepPeople ? ids.filter((id) => active.has(id)) : []);
  return {
    ...structuredClone(data),
    teams: Object.fromEntries(Object.entries(data.teams).map(([k, v]) => [k, keep(v)])),
    grid: {
      ...data.grid,
      rows: data.grid.rows.map((r) => ({
        ...r,
        cells: Object.fromEntries(Object.entries(r.cells).map(([k, v]) => [k, v === null ? null : keep(v)])),
      })),
    },
    duties: data.duties.map((d) => ({ ...d, userIds: keep(d.userIds) })),
    posts: (data.posts ?? []).map((p) => ({ ...p, userIds: keep(p.userIds) })),
    available: [],
    leave: [],
  };
}

/**
 * A sheet with every section and post the team's sheet should have (sections added later get an
 * empty list), and only those (the Kitchen left on an older sheet is dropped, as the server does).
 */
function complete(data: AllocationData, sheet: Props["sheet"], sections: SectionRef[]): AllocationData {
  const teams = Object.fromEntries(sheetSectionIds(sheet.id, sheet.kind, sections).map((id) => [id, data.teams[id] ?? []]));
  const posts = data.posts ?? [];
  const needed = sheet.kind === "gold" && !posts.some((p) => p.id === BOX_OFFICE.id) ? [...posts, { ...BOX_OFFICE, userIds: [] }] : posts;
  return { ...data, teams, posts: needed, grid: { ...data.grid, sectionId: sheet.id } };
}

export type ShiftName = { name: string; short: string; hours: string };
const ShiftNames = createContext<Record<string, ShiftName>>({});

export function Board(props: Props) {
  const { date, initial, previous, members, sections, sheet } = props;
  const [data, setData] = useState<AllocationData | null>(() => (initial ? complete(initial.data, sheet, sections) : null));

  const [autoOnStart, setAutoOnStart] = useState(false);
  // Slots outside this TL's shift start empty (their TL fills them).
  const start = (next: AllocationData) => setData(keepRowsOutside(next, null, props.rowScope));

  return (
    <ShiftNames value={props.shiftNames}>
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 px-4 py-4 pb-40 lg:pb-10">
        <DateBar {...props} hasData={data !== null} />
        {data === null ? (
          <StartCard
            date={date}
            previous={previous}
            onStart={(how) => {
              const active = new Set(members.map((s) => s.id));
              if (how === "auto") {
                setAutoOnStart(true);
                // Yesterday's layout (slots, shifts, sizes, duties), without names; the rules then fill it.
                start(complete(previous ? withActiveOnly(previous.data, active, false) : defaultAllocation(sections, sheet.kind), sheet, sections));
              } else if (how === "default" || !previous) start(complete(defaultAllocation(sections, sheet.kind), sheet, sections));
              else start(complete(withActiveOnly(previous.data, active, how === "copy"), sheet, sections));
            }}
          />
        ) : (
          <Editor {...props} data={data} setData={setData} autoOnStart={autoOnStart} />
        )}
      </main>
    </ShiftNames>
  );
}

/* ---------------------------------------------------------------- */
/* Date bar                                                          */
/* ---------------------------------------------------------------- */

function DateBar({ today, date, minDate, maxDate, hasData, sheet, tabs }: Props & { hasData: boolean }) {
  const router = useRouter();
  const href = (d: string, team: string) => {
    const q = new URLSearchParams();
    if (d !== today) q.set("date", d);
    if (team !== tabs[0]?.slug) q.set("team", team);
    return `/allocation${q.size ? `?${q}` : ""}`;
  };
  const go = (d: string) => router.push(href(d, sheet.slug));
  const chips = [
    { d: today, label: "Today" },
    { d: addDays(today, 1), label: "Tomorrow" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="mr-auto min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{sheet.name} Duty Allocation</h1>
        <p className="text-sm text-muted-foreground">{formatDateLong(date)}</p>
      </div>
      {tabs.length > 1 && (
        <nav className="flex items-center gap-1 rounded-xl border p-1" aria-label="Team">
          {tabs.map((t) => (
            <button
              key={t.slug}
              type="button"
              aria-current={t.slug === sheet.slug ? "page" : undefined}
              onClick={() => router.push(href(date, t.slug))}
              className={cn(
                "h-8 rounded-lg px-3 text-sm font-medium",
                t.slug === sheet.slug ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {t.name}
            </button>
          ))}
        </nav>
      )}
      <div className="flex items-center gap-1 rounded-xl border p-1">
        {chips.map((c) => (
          <button
            key={c.d}
            type="button"
            onClick={() => go(c.d)}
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
          className="h-8 rounded-lg bg-transparent px-2 text-sm [color-scheme:dark]"
          value={date}
          min={minDate}
          max={maxDate}
          onChange={(e) => e.target.value && go(e.target.value)}
        />
      </div>
      {hasData && (
        <Button size="lg" variant="outline" render={<a href={`/api/allocation/pdf?date=${date}&team=${sheet.slug}`} download />} nativeButton={false}>
          <Download /> PDF
        </Button>
      )}
    </div>
  );
}

function StartCard({ date, previous, onStart }: { date: string; previous: Props["previous"]; onStart: (how: "auto" | "copy" | "layout" | "default") => void }) {
  return (
    <section className="mx-auto max-w-xl space-y-4 rounded-2xl border bg-card p-5 text-center">
      <LayoutTemplate className="mx-auto size-10 text-primary" />
      <div>
        <h2 className="text-lg font-semibold">No allocation for {formatDate(date)} yet</h2>
        <p className="text-sm text-muted-foreground">Start from an earlier day and change only what is different.</p>
      </div>
      <div className="grid gap-2">
        <Button size="lg" className="h-12" onClick={() => onStart("auto")}>
          <Sparkles /> Auto allocate by the duty rules
        </Button>
        {previous && (
          <>
            <Button size="lg" variant="outline" className="h-12" onClick={() => onStart("copy")}>
              <Copy /> Copy {formatDate(previous.businessDate)} (names and layout)
            </Button>
            <Button size="lg" variant="outline" className="h-12" onClick={() => onStart("layout")}>
              <LayoutTemplate /> Same layout, empty names
            </Button>
          </>
        )}
        <Button size="lg" variant="ghost" className="h-12" onClick={() => onStart("default")}>
          <Plus /> Start from the standard layout
        </Button>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- */
/* Editor: autosave, drag and drop, tap to place                     */
/* ---------------------------------------------------------------- */

type DragData = { userId: string; from: ZoneId | null };

/** Prefer the zone under the finger; fall back to overlap for small targets. */
const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length ? within : rectIntersection(args);
};

function Editor({
  date,
  initial,
  previous,
  history,
  other,
  members,
  shared,
  shifts,
  sheet,
  sections,
  fixed,
  rowScope,
  data,
  setData,
  autoOnStart,
}: Props & { data: AllocationData; setData: (d: AllocationData) => void; autoOnStart: boolean }) {
  const router = useRouter();
  const staff = members;
  const people = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const [selected, setSelected] = useState<string | null>(null);
  const [editLayout, setEditLayout] = useState(false);
  const [picker, setPicker] = useState<ZoneId | null>(null);
  const [dragging, setDragging] = useState<DragData | null>(null);
  const dndId = useId(); // stable ids for dnd-kit's aria attributes (no hydration mismatch)
  const [autoOpen, setAutoOpen] = useState(autoOnStart);

  /* ---- autosave ---- */
  const [save, setSave] = useState<SaveState>(initial ? "saved" : "idle");
  const versionRef = useRef<string | null>(initial?.version ?? null);
  const pendingRef = useRef<AllocationData | null>(initial ? null : data);
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushRef = useRef<() => Promise<void>>(async () => {});

  const flush = useCallback(async () => {
    if (inFlight.current || !pendingRef.current) return;
    const payload = pendingRef.current;
    pendingRef.current = null;
    inFlight.current = true;
    setSave("saving");
    try {
      const result = await saveAllocation({ businessDate: date, sheetId: sheet.id, data: payload, version: versionRef.current });
      if (result.ok) {
        versionRef.current = result.data!.version;
        setSave(pendingRef.current ? "saving" : "saved");
      } else if (result.fieldErrors?.conflict) {
        pendingRef.current = null;
        toast.error(result.error);
        router.refresh();
        return;
      } else {
        toast.error(result.error);
        setSave("error");
      }
    } catch {
      // Keep the latest unsaved state and retry shortly.
      pendingRef.current ??= payload;
      setSave("error");
      timer.current = setTimeout(() => void flushRef.current(), 4000);
    } finally {
      inFlight.current = false;
    }
    if (pendingRef.current) void flushRef.current();
  }, [date, router, sheet.id]);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const update = useCallback(
    (next: AllocationData) => {
      setData(next);
      pendingRef.current = next;
      setSave("saving");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flushRef.current(), 500);
    },
    [setData],
  );

  // A freshly started (copied/default) board is saved straight away.
  useEffect(() => {
    if (!initial) void flushRef.current();
  }, [initial]);

  // Save before the tab is hidden; warn before leaving with unsaved changes.
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && void flushRef.current();
    const onUnload = (e: BeforeUnloadEvent) => {
      if (pendingRef.current || inFlight.current) e.preventDefault();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onUnload);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  /* ---- placing people ---- */
  /** Placing someone marked on leave means they are here after all. */
  const present = (next: AllocationData, userId: string): AllocationData =>
    next.leave?.includes(userId) ? { ...next, leave: next.leave.filter((id) => id !== userId) } : next;
  /** A slot outside this TL's shift (another shift's TL fills it). */
  const locked = (zone: ZoneId) => {
    if (!zone.startsWith("cell:")) return false;
    const row = data.grid.rows.find((r) => r.id === zone.split(":")[1]);
    return !!row && !canFillRow(row, rowScope);
  };
  const toggleIn = (zone: ZoneId, userId: string) => update(present(addToZone(data, zone, userId, true), userId));
  const onZoneTap = (zone: ZoneId) => {
    if (editLayout || locked(zone)) return;
    if (selected) toggleIn(zone, selected);
    else setPicker(zone);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  const onDragStart = (e: DragStartEvent) => setDragging(e.active.data.current as DragData);
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const drag = e.active.data.current as DragData | undefined;
    if (!drag || (drag.from && locked(drag.from))) return;
    const target = e.over?.id as string | undefined;
    if (target && target !== "pool" && locked(target as ZoneId)) return;
    if (target === "pool" || (!target && drag.from)) {
      // Dropped back on the staff list (or nowhere): take them off that place.
      if (drag.from) update(removeFromZone(data, drag.from, drag.userId));
      return;
    }
    if (!target || target === drag.from) return;
    const zone = target as ZoneId;
    if (getZone(data, zone) === null) return; // unused ("—") cell
    let next = drag.from ? removeFromZone(data, drag.from, drag.userId) : data;
    next = addToZone(next, zone, drag.userId);
    update(present(next, drag.userId));
  };

  const placed = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of staff) m.set(s.id, zonesOf(data, s.id).length);
    return m;
  }, [data, staff]);

  const gridSection = sections.find((s) => s.id === sheet.id) ?? null;
  const sideSections = sheetSideSections(sheet.kind, sections);
  const ctx: ZoneCtx = { data, people, shifts, selected, editLayout, locked, onTap: onZoneTap, onRemove: (z, u) => update(removeFromZone(data, z, u)) };

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <SaveStatus state={save} updatedBy={initial?.updatedByName ?? null} />
        <Button onClick={() => setAutoOpen(true)} className="ml-auto" disabled={editLayout}>
          <Sparkles /> Availability &amp; auto allocate
        </Button>
        {rowScope === "ALL" && (
          <Button
            variant={editLayout ? "default" : "outline"}
            onClick={() => {
              setEditLayout((v) => !v);
              setSelected(null);
            }}
          >
            {editLayout ? <Check /> : <Pencil />} {editLayout ? "Done editing layout" : "Edit layout"}
          </Button>
        )}
      </div>

      {rowScope !== "ALL" && (
        <p className="flex items-start gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-sm text-muted-foreground" data-testid="row-scope">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <span>
            {rowScope === "NONE"
              ? "No shift assigned for this day."
              : rowScope === "MORNING"
                ? "Morning shift: slots up to Special Show – Interval."
                : "Evening shift: slots from Special Show – Finishing."}{" "}
            Other slots: {OTHER_FILLERS[rowScope]}.
          </span>
        </p>
      )}

      <RuleCheck kind={sheet.kind} data={data} previous={previous} members={staff} shifts={shifts} sections={sections} other={other} />

      {selected && !editLayout && (
        <div className="sticky top-16 z-20 flex items-center gap-2 rounded-xl border border-primary/50 bg-primary/15 px-3 py-2 text-sm backdrop-blur">
          <MousePointerClick className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            Placing <b>{people.get(selected)?.fullName}</b>
          </span>
          <Button size="sm" onClick={() => setSelected(null)}>
            Done
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <Pool
          staff={staff}
          shifts={shifts}
          teamName={sheet.name}
          placed={placed}
          leave={new Set(data.leave ?? [])}
          selected={selected}
          onSelect={(id) => setSelected(selected === id ? null : id)}
        />

        <div className="min-w-0 space-y-4">
          {/* Side areas, e.g. "LOUNGE: Sarvesh, Lavanya", "BOX OFFICE: Banu" */}
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {(data.posts ?? []).map((p) => (
              <ZoneBox key={p.id} zone={`post:${p.id}`} ctx={ctx} title={p.label} subtitle="No stock counting" />
            ))}
            {sideSections.map((s) => (
              <ZoneBox key={s.id} zone={`team:${s.id}`} ctx={ctx} title={s.name} subtitle="Counts this section" />
            ))}
            {fixed.map((f) => (
              <div key={f.id} className="rounded-2xl border border-dashed bg-muted/30 p-3" data-testid="fixed-team">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <ChefHat className="size-4 text-primary" aria-hidden /> {f.name}
                </p>
                <p className="text-xs text-muted-foreground">Every day, set by the admin</p>
                <p className="mt-1.5 text-sm">{f.people.length > 0 ? f.people.join(", ") : <span className="text-muted-foreground">No one today</span>}</p>
              </div>
            ))}
          </section>

          {/* The show/slot table */}
          <GridEditor data={data} update={update} ctx={ctx} gridSection={gridSection} />

          {gridSection && (
            <ZoneBox
              zone={`team:${gridSection.id}`}
              ctx={ctx}
              title={`Also in ${gridSection.name}`}
              subtitle={`Counts ${gridSection.name} without a slot in the table`}
            />
          )}

          {(sheet.kind === "lobby" || data.duties.length > 0 || editLayout) && <DutiesEditor data={data} update={update} ctx={ctx} />}
        </div>
      </div>

      <DragOverlay dropAnimation={null}>{dragging && <Chip person={people.get(dragging.userId)} lifted />}</DragOverlay>

      <AutoDialog
        open={autoOpen}
        onOpenChange={setAutoOpen}
        date={date}
        data={data}
        previous={previous}
        history={history}
        other={other}
        members={staff}
        shared={shared}
        shifts={shifts}
        sheet={sheet}
        sections={sections}
        rowScope={rowScope}
        onSaveAvailability={(next) => {
          update(next);
          setAutoOpen(false);
          toast.success("Availability saved.");
        }}
        onApply={(next, conflicts) => {
          update(next);
          setAutoOpen(false);
          setSelected(null);
          if (conflicts) toast.warning(`Allocated. ${conflicts} rule conflict${conflicts === 1 ? "" : "s"} could not be avoided — see the rule check.`);
          else toast.success("Allocated");
        }}
      />

      <PickerDialog
        zone={picker}
        onClose={() => setPicker(null)}
        data={data}
        staff={staff}
        shifts={shifts}
        placed={placed}
        title={picker ? zoneTitle(data, picker, sections) : ""}
        onToggle={(zone, id) => toggleIn(zone, id)}
      />
    </DndContext>
  );
}

function zoneTitle(data: AllocationData, zone: ZoneId, sections: SectionRef[]): string {
  const [kind, a, b] = zone.split(":");
  if (kind === "team") {
    const name = sections.find((s) => s.id === a)?.name ?? "Section";
    return a === data.grid.sectionId ? `Also in ${name}` : name;
  }
  if (kind === "duty") return data.duties.find((d) => d.id === a)?.label ?? "Duty";
  if (kind === "post") return data.posts?.find((p) => p.id === a)?.label ?? "Post";
  const row = data.grid.rows.find((r) => r.id === a);
  const role = data.grid.roles.find((r) => r.id === b);
  return `${row?.label ?? ""} · ${role?.label ?? ""}`;
}

function SaveStatus({ state, updatedBy }: { state: SaveState; updatedBy: string | null }) {
  if (state === "saving")
    return (
      <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Saving…
      </span>
    );
  if (state === "error")
    return (
      <span className="flex items-center gap-1.5 text-sm text-destructive">
        <CloudOff className="size-4" /> Not saved — retrying
      </span>
    );
  if (state === "saved")
    return (
      <span className="flex items-center gap-1.5 text-sm text-success" data-testid="save-status">
        <Cloud className="size-4" /> Saved{updatedBy ? <span className="text-muted-foreground"> · last by {updatedBy}</span> : null}
      </span>
    );
  return null;
}

/* ---------------------------------------------------------------- */
/* People                                                            */
/* ---------------------------------------------------------------- */

/** The person's shift tag (e.g. M / Mid / E), or a warning when the admin has not set a shift. */
function ShiftTag({ userId, shift, inverted = false }: { userId: string; shift: Shift | undefined; inverted?: boolean }) {
  const named = use(ShiftNames)[userId];
  if (!shift)
    return <span className={cn("rounded px-1 text-[10px] font-bold", inverted ? "bg-white/25" : "bg-destructive/20 text-destructive")}>No shift</span>;
  const info = shiftInfo(shift);
  return (
    <span
      title={named ? `${named.name} shift, ${named.hours} (works as ${info.label})` : `${info.label} shift`}
      className={cn("rounded px-1 text-[10px] font-bold", inverted ? "bg-white/25" : "bg-muted text-muted-foreground")}
    >
      {named?.short ?? info.short}
    </span>
  );
}

function Chip({ person, shift, lifted = false, onRemove }: { person?: StaffMember; shift?: Shift; lifted?: boolean; onRemove?: () => void }) {
  if (!person) return null;
  return (
    <span
      className={cn(
        "inline-flex h-8 max-w-full items-center gap-1 rounded-full border bg-card pr-1 pl-3 text-sm font-medium shadow-xs",
        lifted && "rotate-2 border-primary shadow-xl shadow-primary/25",
        !onRemove && "pr-3",
      )}
    >
      <span className="truncate">{person.fullName}</span>
      {person.role === "TL" && <span className="rounded bg-primary/12 px-1 text-[10px] font-bold text-primary">TL</span>}
      {shift && <ShiftTag userId={person.id} shift={shift} />}
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={`Remove ${person.fullName}`}
        >
          <X className="size-3.5" />
        </button>
      )}
    </span>
  );
}

function DraggableChip({ id, data, children, disabled = false }: { id: string; data: DragData; children: React.ReactNode; disabled?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, data, disabled });
  // The wrapper only carries the drag listeners; the button inside stays the one focusable control.
  return (
    <span
      ref={setNodeRef}
      {...attributes}
      role={undefined}
      tabIndex={undefined}
      {...listeners}
      className={cn("max-w-full touch-manipulation", isDragging && "opacity-30")}
    >
      {children}
    </span>
  );
}

function Pool({
  staff,
  shifts,
  teamName,
  placed,
  leave,
  selected,
  onSelect,
}: {
  staff: StaffMember[];
  shifts: Record<string, Shift>;
  teamName: string;
  placed: Map<string, number>;
  leave: Set<string>;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "pool" });
  const [query, setQuery] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);
  const free = staff.filter((s) => !placed.get(s.id) && !leave.has(s.id)).length;
  const q = query.trim().toLowerCase();
  const shown = staff.filter(
    (s) => (!q || s.fullName.toLowerCase().includes(q) || s.code.includes(q)) && (!onlyFree || (!placed.get(s.id) && !leave.has(s.id))),
  );

  return (
    <aside
      ref={setNodeRef}
      className={cn(
        // Phones: a strip pinned to the bottom so names are always at hand. Desktop: a sticky column.
        "fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 p-3 backdrop-blur lg:sticky lg:top-20 lg:inset-auto lg:z-auto lg:rounded-2xl lg:border lg:bg-card",
        isOver && "ring-2 ring-destructive/50",
      )}
      aria-label="Staff"
    >
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find staff" className="h-9 pl-8" aria-label="Find staff" />
        </div>
        <button
          type="button"
          onClick={() => setOnlyFree((v) => !v)}
          aria-pressed={onlyFree}
          className={cn(
            "h-9 shrink-0 rounded-lg border px-2.5 text-xs font-medium",
            onlyFree ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground",
          )}
        >
          Not placed · {free}
        </button>
      </div>
      {staff.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No one in the {teamName} team on this day.</p>
      ) : (
        <ul className="mt-2 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto lg:max-h-[calc(100dvh-14rem)]">
          {shown.map((s) => {
            const n = placed.get(s.id) ?? 0;
            return (
              <li key={s.id} className="max-w-full">
                <DraggableChip id={`pool:${s.id}`} data={{ userId: s.id, from: null }}>
                  <button
                    type="button"
                    onClick={() => onSelect(s.id)}
                    aria-pressed={selected === s.id}
                    className={cn(
                      "inline-flex h-9 max-w-full items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors",
                      selected === s.id ? "border-primary bg-primary text-primary-foreground" : n ? "bg-muted/40 text-muted-foreground" : "bg-background",
                    )}
                  >
                    <span className="truncate">{s.fullName}</span>
                    {s.role === "TL" && (
                      <span className={cn("rounded px-1 text-[10px] font-bold", selected === s.id ? "bg-white/25" : "bg-primary/20 text-primary")}>TL</span>
                    )}
                    <ShiftTag userId={s.id} shift={shifts[s.id]} inverted={selected === s.id} />
                    {leave.has(s.id) && (
                      <span className={cn("rounded px-1 text-[10px] font-bold", selected === s.id ? "bg-white/25" : "bg-warning/20 text-warning")}>Off</span>
                    )}
                    {n > 0 && <span className={cn("rounded-full px-1.5 text-[10px] tabular-nums", selected === s.id ? "bg-white/25" : "bg-muted")}>{n}</span>}
                  </button>
                </DraggableChip>
              </li>
            );
          })}
          {shown.length === 0 && <li className="text-sm text-muted-foreground">No one matches.</li>}
        </ul>
      )}
    </aside>
  );
}

/* ---------------------------------------------------------------- */
/* Zones                                                             */
/* ---------------------------------------------------------------- */

type ZoneCtx = {
  data: AllocationData;
  people: Map<string, StaffMember>;
  shifts: Record<string, Shift>;
  selected: string | null;
  editLayout: boolean;
  /** Slots outside this TL's shift: shown, not changed. */
  locked: (zone: ZoneId) => boolean;
  onTap: (zone: ZoneId) => void;
  onRemove: (zone: ZoneId, userId: string) => void;
};

/** A drop target listing the people in it. Tap: add/remove the selected person, or open the picker. */
function ZoneArea({ zone, ctx, className, compact = false }: { zone: ZoneId; ctx: ZoneCtx; className?: string; compact?: boolean }) {
  const ids = getZone(ctx.data, zone) ?? [];
  const locked = ctx.locked(zone);
  const { setNodeRef, isOver } = useDroppable({ id: zone, disabled: ctx.editLayout || locked });
  const hasSelected = ctx.selected !== null && ids.includes(ctx.selected);
  return (
    <div
      ref={setNodeRef}
      role={locked ? undefined : "button"}
      tabIndex={ctx.editLayout || locked ? -1 : 0}
      aria-disabled={locked || undefined}
      data-zone={zone}
      data-locked={locked || undefined}
      onClick={() => ctx.onTap(zone)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          ctx.onTap(zone);
        }
      }}
      className={cn(
        "flex min-h-11 flex-wrap content-start items-start gap-1.5 rounded-lg p-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        !ctx.editLayout && !locked && "cursor-pointer hover:bg-foreground/5",
        locked && "opacity-60",
        isOver && "bg-primary/20 ring-2 ring-primary",
        ctx.selected && !ctx.editLayout && !hasSelected && "ring-1 ring-primary/40 ring-dashed",
        className,
      )}
    >
      {ids.map((id) => (
        <DraggableChip key={id} id={`${zone}|${id}`} data={{ userId: id, from: zone }} disabled={locked}>
          <Chip
            person={ctx.people.get(id)}
            shift={zone.startsWith("cell:") ? ctx.shifts[id] : undefined}
            onRemove={ctx.editLayout || locked ? undefined : () => ctx.onRemove(zone, id)}
          />
        </DraggableChip>
      ))}
      {ids.length === 0 && (
        <span className={cn("flex h-8 items-center px-1.5 text-xs text-muted-foreground/70", compact && "sr-only")}>
          {ctx.editLayout || locked ? "Empty" : "Drop or tap to add"}
        </span>
      )}
    </div>
  );
}

function ZoneBox({ zone, ctx, title, subtitle }: { zone: ZoneId; ctx: ZoneCtx; title: string; subtitle: string }) {
  return (
    <div className="rounded-2xl border bg-card p-3">
      <p className="text-sm font-semibold tracking-wide uppercase">{title}</p>
      <p className="mb-2 text-xs text-muted-foreground">{subtitle}</p>
      <ZoneArea zone={zone} ctx={ctx} className="border border-dashed" />
    </div>
  );
}

/* ---------------------------------------------------------------- */
/* Grid (show / slot table)                                          */
/* ---------------------------------------------------------------- */

function InlineLabel({ value, onChange, className, ariaLabel }: { value: string; onChange: (v: string) => void; className?: string; ariaLabel: string }) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  return (
    <Input
      value={draft}
      maxLength={LABEL_MAX}
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const v = draft.replace(/\s+/g, " ").trim();
        if (v && v !== value) onChange(v);
        else setDraft(value);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={cn("h-8", className)}
    />
  );
}

/** Which shifts work a slot: tags when viewing, toggles when editing the layout. */
function RowShifts({ row, edit, onChange }: { row: GridRow; edit: boolean; onChange: (shifts: Shift[]) => void }) {
  const on = rowShifts(row);
  if (!edit) {
    return (
      <span className="mt-1 flex flex-wrap gap-1">
        {SHIFTS.filter((s) => on.includes(s.id)).map((s) => (
          <span
            key={s.id}
            title={`${s.label}-type shifts: ${s.note}`}
            className="rounded bg-background/60 px-1.5 text-[10px] font-medium text-muted-foreground"
          >
            {s.label}
          </span>
        ))}
      </span>
    );
  }
  return (
    <span role="group" aria-label={`Shifts for ${row.label}`} className="mt-1 flex flex-wrap gap-1">
      {SHIFTS.map((s) => {
        const checked = on.includes(s.id);
        return (
          <button
            key={s.id}
            type="button"
            role="checkbox"
            aria-checked={checked}
            title={`${s.label}-type shifts: ${s.note}`}
            onClick={() => {
              const next = checked ? on.filter((x) => x !== s.id) : [...on, s.id];
              if (next.length) onChange(SHIFTS.map((x) => x.id).filter((x) => next.includes(x)));
            }}
            className={cn("h-7 rounded-md border px-2 text-[11px]", checked ? "border-primary bg-primary/20 text-primary" : "text-muted-foreground")}
          >
            {s.label}
          </button>
        );
      })}
    </span>
  );
}

function GridEditor({
  data,
  update,
  ctx,
  gridSection,
}: {
  data: AllocationData;
  update: (d: AllocationData) => void;
  ctx: ZoneCtx;
  gridSection: SectionRef | null;
}) {
  const { roles, rows } = data.grid;
  const edit = ctx.editLayout;
  const setGrid = (grid: Partial<AllocationData["grid"]>) => update({ ...data, grid: { ...data.grid, ...grid } });
  const setRow = (id: string, patch: Partial<GridRow>) => setGrid({ rows: rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

  return (
    <section className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
        <h2 className="text-lg font-bold tracking-wide uppercase">{gridSection?.name ?? "Show slots"}</h2>
        {edit && <p className="ml-auto text-xs text-muted-foreground">Set which shifts work each slot and how many people each role needs.</p>}
      </div>

      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[640px] table-fixed border-collapse text-sm">
          <thead>
            <tr>
              <th className="w-[26%] bg-[#37474F] px-3 py-2 text-left font-semibold text-white">Show / Slot</th>
              {roles.map((role, i) => (
                <th key={role.id} className={cn("px-2 py-2 text-left font-semibold", ROLE_TONES[i % ROLE_TONES.length].head)}>
                  {edit ? (
                    <InlineLabel
                      value={role.label}
                      ariaLabel="Column name"
                      className="border-white/30 bg-black/20 text-white"
                      onChange={(label) => setGrid({ roles: roles.map((r) => (r.id === role.id ? { ...r, label } : r)) })}
                    />
                  ) : (
                    role.label
                  )}
                </th>
              ))}
              {edit && <th className="w-12 bg-[#37474F]" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={row.id} className="border-t border-background">
                <td className="bg-[#37474F]/8 px-3 py-2 align-top font-medium">
                  {edit ? (
                    <InlineLabel value={row.label} ariaLabel="Slot name" onChange={(label) => setRow(row.id, { label })} />
                  ) : (
                    <span>
                      {ri + 1}. {row.label}
                    </span>
                  )}
                  <RowShifts row={row} edit={edit} onChange={(shifts) => setRow(row.id, { shifts })} />
                </td>
                {roles.map((role, i) => {
                  const cell = row.cells[role.id];
                  const zone: ZoneId = `cell:${row.id}:${role.id}`;
                  const want = rowSize(
                    row,
                    roles.map((r) => r.id),
                  )[role.id];
                  return (
                    <td key={role.id} className={cn("border-l border-background p-1 align-top", ROLE_TONES[i % ROLE_TONES.length].cell)}>
                      {cell === null || cell === undefined ? (
                        edit ? (
                          <button
                            type="button"
                            className="flex h-11 w-full items-center justify-center gap-1 rounded-lg border border-dashed text-xs text-muted-foreground hover:bg-muted"
                            onClick={() => update(setZone(data, zone, []))}
                          >
                            <Plus className="size-3.5" /> Use this slot
                          </button>
                        ) : (
                          <span className="flex h-11 items-center justify-center text-muted-foreground">—</span>
                        )
                      ) : (
                        <>
                          <ZoneArea zone={zone} ctx={ctx} compact />
                          {edit && (
                            <label className="mt-1 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
                              Needs
                              <select
                                aria-label={`People needed: ${row.label}, ${role.label}`}
                                className="h-7 rounded-md border bg-background px-1 text-xs"
                                value={want ?? 0}
                                onChange={(e) =>
                                  setRow(row.id, {
                                    size: {
                                      ...rowSize(
                                        row,
                                        roles.map((r) => r.id),
                                      ),
                                      ...row.size,
                                      [role.id]: Number(e.target.value),
                                    } as Record<string, number>,
                                  })
                                }
                              >
                                {Array.from({ length: MAX_SIZE + 1 }, (_, n) => (
                                  <option key={n} value={n}>
                                    {n}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {edit && (
                            <button
                              type="button"
                              className="mt-1 flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] text-muted-foreground hover:bg-muted"
                              onClick={() =>
                                update({
                                  ...data,
                                  grid: {
                                    ...data.grid,
                                    rows: rows.map((r) => (r.id === row.id ? { ...r, cells: { ...r.cells, [role.id]: null } } : r)),
                                  },
                                })
                              }
                            >
                              <CircleSlash className="size-3" /> Not used (—)
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  );
                })}
                {edit && (
                  <td className="p-1 text-center align-middle">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${row.label}`}
                      onClick={() => setGrid({ rows: rows.filter((r) => r.id !== row.id) })}
                    >
                      <Trash2 className="text-destructive" />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && rows.length < MAX_ROWS && (
        <div className="border-t p-2">
          <Button
            variant="outline"
            onClick={() =>
              setGrid({
                rows: [
                  ...rows,
                  {
                    id: newId(),
                    label: "New slot",
                    cells: Object.fromEntries(roles.map((r) => [r.id, [] as string[]])),
                    shifts: SHIFTS.map((x) => x.id),
                    size: Object.fromEntries(roles.map((r) => [r.id, 1])),
                  },
                ],
              })
            }
          >
            <Plus /> Add slot
          </Button>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- */
/* Extra duties                                                      */
/* ---------------------------------------------------------------- */

function DutiesEditor({ data, update, ctx }: { data: AllocationData; update: (d: AllocationData) => void; ctx: ZoneCtx }) {
  const edit = ctx.editLayout;
  if (!edit && data.duties.length === 0) return null;
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-3">
      <h2 className="text-sm font-semibold tracking-wide uppercase">Other duties</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {data.duties.map((d) => (
          <li key={d.id} className="rounded-xl border p-2">
            <div className="mb-1 flex items-center gap-2">
              {edit ? (
                <>
                  <InlineLabel
                    value={d.label}
                    ariaLabel="Duty name"
                    onChange={(label) => update({ ...data, duties: data.duties.map((x) => (x.id === d.id ? { ...x, label } : x)) })}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${d.label}`}
                    onClick={() => update({ ...data, duties: data.duties.filter((x) => x.id !== d.id) })}
                  >
                    <Trash2 className="text-destructive" />
                  </Button>
                </>
              ) : (
                <p className="px-1 text-sm font-medium">{d.label}</p>
              )}
            </div>
            <ZoneArea zone={`duty:${d.id}`} ctx={ctx} className="border border-dashed" />
          </li>
        ))}
      </ul>
      {edit && data.duties.length < MAX_DUTIES && (
        <Button variant="outline" onClick={() => update({ ...data, duties: [...data.duties, { id: newId(), label: "New duty", userIds: [] }] })}>
          <Plus /> Add duty
        </Button>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- */
/* Picker: tap a place → tick names                                  */
/* ---------------------------------------------------------------- */

function PickerDialog({
  zone,
  onClose,
  data,
  staff,
  shifts,
  placed,
  title,
  onToggle,
}: {
  zone: ZoneId | null;
  onClose: () => void;
  data: AllocationData;
  staff: StaffMember[];
  shifts: Record<string, Shift>;
  placed: Map<string, number>;
  title: string;
  onToggle: (zone: ZoneId, userId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const doneRef = useRef<HTMLButtonElement>(null);
  const inZone = new Set(zone ? (getZone(data, zone) ?? []) : []);
  const q = query.trim().toLowerCase();
  const shown = staff.filter((s) => !q || s.fullName.toLowerCase().includes(q) || s.code.includes(q));
  return (
    <Dialog
      open={zone !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
          setQuery("");
        }
      }}
    >
      {/* Focus "Done", not the search box, so phones don't open the keyboard. */}
      <DialogContent className="sm:max-w-md" initialFocus={doneRef}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Tick everyone for this place.</DialogDescription>
        </DialogHeader>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find staff" className="h-10" aria-label="Find staff" />
        <ul className="-mx-1 max-h-[55dvh] overflow-y-auto">
          {shown.map((s) => {
            const on = inZone.has(s.id);
            const elsewhere = (placed.get(s.id) ?? 0) - (on ? 1 : 0);
            return (
              <li key={s.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => zone && onToggle(zone, s.id)}
                  className="flex h-12 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-muted"
                >
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-md border",
                      on ? "border-primary bg-primary text-primary-foreground" : "border-border",
                    )}
                  >
                    {on && <Check className="size-4" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{s.fullName}</span>
                  {s.role === "TL" && <span className="rounded bg-primary/12 px-1 text-[10px] font-bold text-primary">TL</span>}
                  <ShiftTag userId={s.id} shift={shifts[s.id]} />
                  {elsewhere > 0 && <span className="text-xs text-muted-foreground">{elsewhere} other</span>}
                </button>
              </li>
            );
          })}
          {shown.length === 0 && <li className="p-3 text-sm text-muted-foreground">No one matches.</li>}
        </ul>
        <DialogFooter>
          <Button ref={doneRef} size="lg" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- */
/* Rule check                                                        */
/* ---------------------------------------------------------------- */

function RuleCheck({
  kind,
  data,
  previous,
  members,
  shifts,
  sections,
  other,
}: {
  kind: SheetKind;
  data: AllocationData;
  previous: Props["previous"];
  members: StaffMember[];
  shifts: Record<string, Shift>;
  sections: SectionRef[];
  other: AllocationData | null;
}) {
  const issues = useMemo(
    () => checkRules({ kind, data, previous: previous?.data ?? null, members, shifts, sections, other }),
    [kind, data, previous, members, shifts, sections, other],
  );
  if (issues.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 px-3 py-2 text-sm text-success" data-testid="rule-check">
        <ShieldCheck className="size-4 shrink-0" /> All duty rules are met
        {previous ? <span className="text-muted-foreground"> · compared with {formatDate(previous.businessDate)}</span> : null}
      </p>
    );
  }
  return (
    <details className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm" data-testid="rule-check">
      <summary className="flex cursor-pointer items-center gap-2 font-medium text-warning">
        <ShieldAlert className="size-4 shrink-0" />
        {issues.length} rule {issues.length === 1 ? "issue" : "issues"}
        {previous ? <span className="font-normal text-muted-foreground"> · compared with {formatDate(previous.businessDate)}</span> : null}
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-6 text-foreground/90">
        {issues.map((issue) => (
          <li key={issue}>{issue}</li>
        ))}
      </ul>
    </details>
  );
}

/* ---------------------------------------------------------------- */
/* Auto allocation                                                   */
/* ---------------------------------------------------------------- */

type AutoProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  date: string;
  data: AllocationData;
  previous: Props["previous"];
  history: Props["history"];
  other: AllocationData | null;
  members: StaffMember[];
  shared: string[];
  shifts: Record<string, Shift>;
  sheet: Props["sheet"];
  sections: SectionRef[];
  rowScope: RowScope;
  onSaveAvailability: (data: AllocationData) => void;
  onApply: (data: AllocationData, conflicts: number) => void;
};

function AutoDialog(props: AutoProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-2xl">{props.open && <AutoForm {...props} />}</DialogContent>
    </Dialog>
  );
}

type Mark = "yes" | "no";
type AreaOption = { key: string; name: string };

/** Where a person is on a sheet, as an area key (team table, side section, post). */
function areaOnSheet(d: AllocationData, id: string): string | null {
  if (d.grid.sectionId) {
    if ((d.teams[d.grid.sectionId] ?? []).includes(id)) return d.grid.sectionId;
    for (const row of d.grid.rows) for (const ids of Object.values(row.cells)) if (ids?.includes(id)) return d.grid.sectionId;
  }
  for (const [sid, ids] of Object.entries(d.teams)) if (ids.includes(id)) return sid;
  for (const p of d.posts ?? []) if (p.userIds.includes(id)) return `post:${p.id}`;
  return null;
}

/**
 * Step 1: the TL marks every team member available / not available.
 * Step 2: chooses each available member's area. Then the table is filled by the rules.
 */
function AutoForm({ date, data, previous, history, other, members, shared, shifts, sheet, sections, rowScope, onApply, onSaveAvailability }: AutoProps) {
  const staff = members;
  const home = sheet.id;
  const options: AreaOption[] = [
    { key: home, name: sheet.name },
    ...(data.posts ?? []).map((p) => ({ key: `post:${p.id}`, name: p.label })),
    ...sheetSideSections(sheet.kind, sections).map((s) => ({ key: s.id, name: s.name })),
  ];
  const awayOption: AreaOption = { key: AWAY, name: "Other team" };
  const optionsFor = (id: string) => (shared.includes(id) ? [...options, awayOption] : options);
  const nameOf = (key: string) => [...options, awayOption].find((o) => o.key === key)?.name ?? null;

  const [marks, setMarks] = useState<Map<string, Mark>>(() => {
    const m = new Map<string, Mark>();
    for (const id of data.available ?? []) m.set(id, "yes");
    for (const id of data.leave ?? []) m.set(id, "no");
    return m;
  });
  const allMarked = staff.every((s) => marks.has(s.id));
  const [step, setStep] = useState<"availability" | "areas">(allMarked ? "areas" : "availability");

  // Area per member, starting from where they are on the board now.
  const [area, setArea] = useState<Map<string, string>>(() => {
    const m = new Map<string, string>();
    for (const s of staff) {
      const key = areaOnSheet(data, s.id);
      if (key && options.some((o) => o.key === key)) m.set(s.id, key);
      else if (shared.includes(s.id) && other && areaOnSheet(other, s.id)) m.set(s.id, AWAY);
    }
    // The other shift's TL has already allocated: people left for this shift's slots work the team's table.
    if (rowScope !== "ALL" && placedPeople(data).size > 0) {
      const mine = data.grid.rows.filter((r) => canFillRow(r, rowScope));
      for (const s of staff) if (!m.has(s.id) && mine.some((r) => rowShifts(r).includes(shifts[s.id]))) m.set(s.id, home);
    }
    return m;
  });

  const available = staff.filter((s) => marks.get(s.id) === "yes");
  const leave = staff.filter((s) => marks.get(s.id) === "no").map((s) => s.id);
  const areas: Areas = Object.fromEntries([...options, awayOption].map((o) => [o.key, available.filter((s) => area.get(s.id) === o.key).map((s) => s.id)]));
  const common = {
    kind: sheet.kind,
    current: data,
    members: staff,
    shared,
    shifts,
    available: available.map((s) => s.id),
    leave,
    previous: previous?.data ?? null,
    history: history.map((h) => h.data),
    other,
    sections,
    seed: `${date}:${sheet.slug}`,
    scope: rowScope,
  };
  const result = useMemo(
    () => (step === "areas" ? autoAllocate({ ...common, areas }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `common`/`areas` derive from these
    [step, marks, area, data, previous, history, other, staff, shifts, sections, date, rowScope],
  );

  const yesterday = (id: string): string | null => {
    const key = previous ? areaOnSheet(previous.data, id) : null;
    return key ? (nameOf(key) ?? sections.find((s) => s.id === key)?.name ?? null) : null;
  };
  const tl = (id: string) => staff.find((s) => s.id === id)?.role === "TL";
  const fullName = (id: string) => staff.find((s) => s.id === id)?.fullName;
  const warnings: string[] = [];
  const lounge = sheet.kind === "lobby" ? options.find((o) => o.key !== home && sections.find((s) => s.id === o.key)?.slug === "lounge") : undefined;
  if (lounge) {
    const l = areas[lounge.key] ?? [];
    const tlsHere = available.filter((s) => s.role === "TL" && area.get(s.id) !== AWAY).length;
    if (l.length !== 2) warnings.push(`Rule: the Lounge has 2 people (now ${l.length}).`);
    if (tlsHere >= 2 && l.filter(tl).length !== 1) warnings.push(`Rule: with two TLs, one TL is in the Lounge (now ${l.filter(tl).length}).`);
    for (const id of l)
      if (previous && (previous.data.teams[lounge.key] ?? []).includes(id)) warnings.push(`Rule: ${fullName(id)} was in the Lounge yesterday.`);
  }

  const setMark = (id: string, mark: Mark) => setMarks((prev) => new Map(prev).set(id, mark));
  const saveAvailability = () => {
    const off = new Set(leave);
    const strip = (ids: string[]) => ids.filter((id) => !off.has(id));
    onSaveAvailability({
      ...data,
      available: available.map((s) => s.id),
      leave,
      teams: Object.fromEntries(Object.entries(data.teams).map(([k, v]) => [k, strip(v)])),
      grid: {
        ...data.grid,
        rows: data.grid.rows.map((r) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).map(([k, v]) => [k, v === null ? null : strip(v)])) })),
      },
      duties: data.duties.map((d) => ({ ...d, userIds: strip(d.userIds) })),
      posts: (data.posts ?? []).map((p) => ({ ...p, userIds: strip(p.userIds) })),
    });
  };

  if (step === "availability") {
    const marked = staff.filter((s) => marks.has(s.id)).length;
    return (
      <>
        <DialogHeader>
          <DialogTitle>
            {sheet.name} availability · {formatDateLong(date)}
          </DialogTitle>
          <DialogDescription>Mark every member of the {sheet.name} team. Auto allocation starts once everyone is marked.</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 overflow-y-auto px-1">
          <div className="mb-2 flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground" data-testid="marked-count">
              {marked} of {staff.length} marked
            </span>
            <Button variant="outline" size="sm" onClick={() => setMarks(new Map(staff.map((s) => [s.id, marks.get(s.id) ?? "yes"])))}>
              <Check /> Mark the rest available
            </Button>
          </div>
          {staff.length === 0 && (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
              No one is in the {sheet.name} team on this day yet. The admin sets teams on the daily roster.
            </p>
          )}
          <ul className="divide-y rounded-xl border">
            {staff.map((s) => {
              const m = marks.get(s.id);
              return (
                <li key={s.id} className="flex items-center gap-2 px-3 py-2">
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate font-medium">
                    <span className="truncate">{s.fullName}</span>
                    {s.role === "TL" && <span className="rounded bg-primary/12 px-1 text-[10px] font-bold text-primary">TL</span>}
                    <ShiftTag userId={s.id} shift={shifts[s.id]} />
                  </span>
                  <div role="radiogroup" aria-label={`${s.fullName} availability`} className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={m === "yes"}
                      onClick={() => setMark(s.id, "yes")}
                      className={cn("h-9 rounded-lg border px-3 text-sm", m === "yes" ? "border-success bg-success/20 text-success" : "text-muted-foreground")}
                    >
                      Available
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={m === "no"}
                      onClick={() => setMark(s.id, "no")}
                      className={cn(
                        "h-9 rounded-lg border px-3 text-sm",
                        m === "no" ? "border-destructive bg-destructive/15 text-destructive" : "text-muted-foreground",
                      )}
                    >
                      Not available
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        <DialogFooter>
          <Button variant="outline" size="lg" onClick={saveAvailability}>
            Save availability
          </Button>
          <Button size="lg" disabled={!allMarked || staff.length === 0} onClick={() => setStep("areas")}>
            Next: choose areas
          </Button>
        </DialogFooter>
      </>
    );
  }

  const unassigned = available.filter((s) => !area.get(s.id)).length;
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {sheet.name} areas · {formatDateLong(date)}
        </DialogTitle>
        <DialogDescription>{previous ? `Rotation from ${formatDate(previous.businessDate)}` : "Assign each member to an area"}</DialogDescription>
      </DialogHeader>
      <div className="-mx-1 min-h-0 overflow-y-auto px-1">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          {options.map((o) => (
            <span key={o.key} className="rounded-full border px-2.5 py-1 text-xs">
              {o.name} · {available.filter((p) => area.get(p.id) === o.key).length}
            </span>
          ))}
          {unassigned > 0 && <span className="text-xs text-warning">{unassigned} not chosen</span>}
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() => {
              const suggestion = suggestAreas(common);
              const next = new Map(area);
              for (const [key, ids] of Object.entries(suggestion)) for (const id of ids) if (area.get(id) !== AWAY) next.set(id, key);
              setArea(next);
            }}
          >
            <Sparkles /> Suggest by the rules
          </Button>
        </div>
        <ul className="divide-y rounded-xl border">
          {available.map((s) => {
            const was = yesterday(s.id);
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate font-medium">
                  <span className="truncate">{s.fullName}</span>
                  {s.role === "TL" && <span className="rounded bg-primary/12 px-1 text-[10px] font-bold text-primary">TL</span>}
                  <ShiftTag userId={s.id} shift={shifts[s.id]} />
                  {was && <span className="text-xs font-normal text-muted-foreground">yesterday: {was}</span>}
                </span>
                <div role="radiogroup" aria-label={`${s.fullName} area`} className="flex shrink-0 flex-wrap gap-1">
                  {optionsFor(s.id).map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      role="radio"
                      aria-checked={area.get(s.id) === o.key}
                      onClick={() => setArea((prev) => new Map(prev).set(s.id, o.key))}
                      className={cn(
                        "h-9 rounded-lg border px-2.5 text-sm",
                        area.get(s.id) === o.key ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
                      )}
                    >
                      {o.name}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
        {staff.some((s) => marks.get(s.id) === "no") && (
          <p className="mt-2 text-xs text-muted-foreground">
            Not available:{" "}
            {staff
              .filter((s) => marks.get(s.id) === "no")
              .map((s) => s.fullName)
              .join(", ")}
          </p>
        )}
        {warnings.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        {result && !result.ok && (
          <ul className="mt-3 space-y-1 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
            {result.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" size="lg" onClick={() => setStep("availability")}>
          Back
        </Button>
        <Button
          size="lg"
          disabled={!result?.ok}
          onClick={() => {
            if (!result?.ok) return;
            onApply(result.data, checkRules({ ...common, data: result.data }).length);
          }}
        >
          <Sparkles /> Allocate
        </Button>
      </DialogFooter>
    </>
  );
}
