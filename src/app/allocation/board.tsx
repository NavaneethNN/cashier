"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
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
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { saveAllocation } from "@/actions/allocation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  addToZone,
  type AllocationData,
  defaultAllocation,
  getZone,
  LABEL_MAX,
  MAX_DUTIES,
  MAX_ROWS,
  removeFromZone,
  type SectionRef,
  setZone,
  type StaffMember,
  type ZoneId,
  zonesOf,
} from "@/lib/allocation";
import { type Areas, autoAllocate, checkRules, findGold, findLounge, suggestAreas } from "@/lib/auto-allocation";
import { addDays, formatDate, formatDateLong } from "@/lib/dates";

type Props = {
  today: string;
  date: string;
  minDate: string;
  maxDate: string;
  initial: { data: AllocationData; version: string; updatedByName: string | null } | null;
  /** The latest earlier sheet (normally yesterday's). */
  previous: { businessDate: string; data: AllocationData } | null;
  /** Earlier sheets, newest first, for fair rotation. */
  history: { businessDate: string; data: AllocationData }[];
  staff: StaffMember[];
  sections: SectionRef[];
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
    leave: [],
  };
}

/** Starting point for auto allocation: yesterday's layout, with only other sections' teams (e.g. Kitchen) kept. */
function autoBase(previous: Props["previous"], active: Set<string>, sections: SectionRef[]): AllocationData {
  if (!previous) return defaultAllocation(sections);
  const base = withActiveOnly(previous.data, active, false);
  const lounge = findLounge(sections)?.id;
  for (const [sid, ids] of Object.entries(previous.data.teams)) {
    if (sid !== lounge && sid !== previous.data.grid.sectionId) base.teams[sid] = ids.filter((id) => active.has(id));
  }
  return base;
}

export function Board(props: Props) {
  const { date, initial, previous, staff, sections } = props;
  const [data, setData] = useState<AllocationData | null>(() => {
    if (!initial) return null;
    // Sections added since the day was saved get an empty team.
    const teams = { ...Object.fromEntries(sections.map((s) => [s.id, [] as string[]])), ...initial.data.teams };
    return { ...initial.data, teams };
  });

  const [autoOnStart, setAutoOnStart] = useState(false);
  const start = (next: AllocationData) => setData(next);

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 px-4 py-4 pb-40 lg:pb-10">
      <DateBar {...props} hasData={data !== null} />
      {data === null ? (
        <StartCard
          date={date}
          previous={previous}
          onStart={(how) => {
            const active = new Set(staff.map((s) => s.id));
            if (how === "auto") {
              setAutoOnStart(true);
              start(autoBase(previous, active, sections));
            } else if (how === "default" || !previous) start(defaultAllocation(sections));
            else start(withActiveOnly(previous.data, active, how === "copy"));
          }}
        />
      ) : (
        <Editor {...props} data={data} setData={setData} autoOnStart={autoOnStart} />
      )}
    </main>
  );
}

/* ---------------------------------------------------------------- */
/* Date bar                                                          */
/* ---------------------------------------------------------------- */

function DateBar({ today, date, minDate, maxDate, hasData }: Props & { hasData: boolean }) {
  const router = useRouter();
  const go = (d: string) => router.push(d === today ? "/allocation" : `/allocation?date=${d}`);
  const chips = [
    { d: today, label: "Today" },
    { d: addDays(today, 1), label: "Tomorrow" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="mr-auto min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Duty Allocation</h1>
        <p className="text-sm text-muted-foreground">{formatDateLong(date)}</p>
      </div>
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
        <Button
          size="lg"
          variant="outline"
          render={<a href={`/api/allocation/pdf?date=${date}`} download />}
          nativeButton={false}
        >
          <Download /> PDF
        </Button>
      )}
    </div>
  );
}

function StartCard({
  date,
  previous,
  onStart,
}: {
  date: string;
  previous: Props["previous"];
  onStart: (how: "auto" | "copy" | "layout" | "default") => void;
}) {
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
  staff,
  sections,
  data,
  setData,
  autoOnStart,
}: Props & { data: AllocationData; setData: (d: AllocationData) => void; autoOnStart: boolean }) {
  const router = useRouter();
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
      const result = await saveAllocation({ businessDate: date, data: payload, version: versionRef.current });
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
  }, [date, router]);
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
  const toggleIn = (zone: ZoneId, userId: string) => update(present(addToZone(data, zone, userId, true), userId));
  const onZoneTap = (zone: ZoneId) => {
    if (editLayout) return;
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
    if (!drag) return;
    const target = e.over?.id as string | undefined;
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

  const gridSection = sections.find((s) => s.id === data.grid.sectionId) ?? null;
  const teamSections = sections.filter((s) => s.id !== data.grid.sectionId);
  const ctx: ZoneCtx = { data, people, selected, editLayout, onTap: onZoneTap, onRemove: (z, u) => update(removeFromZone(data, z, u)) };

  return (
    <DndContext id={dndId} sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
      <div className="flex flex-wrap items-center gap-2">
        <SaveStatus state={save} updatedBy={initial?.updatedByName ?? null} />
        <Button onClick={() => setAutoOpen(true)} className="ml-auto" disabled={editLayout}>
          <Sparkles /> Availability &amp; auto allocate
        </Button>
        <Button
          variant={editLayout ? "default" : "outline"}
          onClick={() => {
            setEditLayout((v) => !v);
            setSelected(null);
          }}
        >
          {editLayout ? <Check /> : <Pencil />} {editLayout ? "Done editing layout" : "Edit layout"}
        </Button>
      </div>

      <RuleCheck data={data} previous={previous} staff={staff} sections={sections} />

      {selected && !editLayout && (
        <div className="sticky top-16 z-20 flex items-center gap-2 rounded-xl border border-primary/50 bg-primary/15 px-3 py-2 text-sm backdrop-blur">
          <MousePointerClick className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            Tap places to add or remove <b>{people.get(selected)?.fullName}</b>.
          </span>
          <Button size="sm" onClick={() => setSelected(null)}>
            Done
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <Pool
          staff={staff}
          placed={placed}
          leave={new Set(data.leave ?? [])}
          selected={selected}
          onSelect={(id) => setSelected(selected === id ? null : id)}
        />

        <div className="min-w-0 space-y-4">
          {/* Section teams, e.g. "LOUNGE: Sarvesh, Lavanya" */}
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {teamSections.map((s) => (
              <ZoneBox key={s.id} zone={`team:${s.id}`} ctx={ctx} title={s.name} subtitle="Counts this section" />
            ))}
          </section>

          {/* The show/slot table */}
          <GridEditor data={data} update={update} ctx={ctx} sections={sections} gridSection={gridSection} />

          {gridSection && (
            <ZoneBox
              zone={`team:${gridSection.id}`}
              ctx={ctx}
              title={`Also in ${gridSection.name}`}
              subtitle={`Counts ${gridSection.name} without a slot in the table`}
            />
          )}

          <DutiesEditor data={data} update={update} ctx={ctx} />
        </div>
      </div>

      <DragOverlay dropAnimation={null}>
        {dragging && <Chip person={people.get(dragging.userId)} lifted />}
      </DragOverlay>

      <AutoDialog
        open={autoOpen}
        onOpenChange={setAutoOpen}
        date={date}
        data={data}
        previous={previous}
        history={history}
        staff={staff}
        sections={sections}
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
          else toast.success("Allocated by the duty rules. Drag names to adjust.");
        }}
      />

      <PickerDialog
        zone={picker}
        onClose={() => setPicker(null)}
        data={data}
        staff={staff}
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

function Chip({ person, lifted = false, onRemove }: { person?: StaffMember; lifted?: boolean; onRemove?: () => void }) {
  if (!person) return null;
  return (
    <span
      className={cn(
        "inline-flex h-8 max-w-full items-center gap-1 rounded-full border bg-background pr-1 pl-3 text-sm font-medium",
        lifted && "rotate-2 border-primary shadow-xl shadow-black/40",
        !onRemove && "pr-3",
      )}
    >
      <span className="truncate">{person.fullName}</span>
      {person.role === "TL" && <span className="rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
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

function DraggableChip({ id, data, children }: { id: string; data: DragData; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, data });
  // The wrapper only carries the drag listeners; the button inside stays the one focusable control.
  return (
    <span ref={setNodeRef} {...attributes} role={undefined} tabIndex={undefined} {...listeners} className={cn("max-w-full touch-manipulation", isDragging && "opacity-30")}>
      {children}
    </span>
  );
}

function Pool({
  staff,
  placed,
  leave,
  selected,
  onSelect,
}: {
  staff: StaffMember[];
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
  const shown = staff.filter((s) => (!q || s.fullName.toLowerCase().includes(q) || s.code.includes(q)) && (!onlyFree || (!placed.get(s.id) && !leave.has(s.id))));

  return (
    <aside
      ref={setNodeRef}
      className={cn(
        // Phones: a strip pinned to the bottom so names are always at hand. Desktop: a sticky column.
        "fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 backdrop-blur lg:sticky lg:top-20 lg:inset-auto lg:z-auto lg:rounded-2xl lg:border lg:bg-card",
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
      <p className="mt-2 hidden text-xs text-muted-foreground lg:block">
        Drag a name onto a place, or tap a name and then tap places. Drag a placed name back here to remove it.
      </p>
      {staff.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No staff yet. The admin adds staff in Admin → Staff.</p>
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
                      <span className={cn("rounded px-1 text-[10px] font-bold", selected === s.id ? "bg-black/20" : "bg-primary/20 text-primary")}>TL</span>
                    )}
                    {leave.has(s.id) && (
                      <span className={cn("rounded px-1 text-[10px] font-bold", selected === s.id ? "bg-black/20" : "bg-warning/20 text-warning")}>
                        Off
                      </span>
                    )}
                    {n > 0 && (
                      <span className={cn("rounded-full px-1.5 text-[10px] tabular-nums", selected === s.id ? "bg-black/20" : "bg-muted")}>{n}</span>
                    )}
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
  selected: string | null;
  editLayout: boolean;
  onTap: (zone: ZoneId) => void;
  onRemove: (zone: ZoneId, userId: string) => void;
};

/** A drop target listing the people in it. Tap: add/remove the selected person, or open the picker. */
function ZoneArea({ zone, ctx, className, compact = false }: { zone: ZoneId; ctx: ZoneCtx; className?: string; compact?: boolean }) {
  const ids = getZone(ctx.data, zone) ?? [];
  const { setNodeRef, isOver } = useDroppable({ id: zone, disabled: ctx.editLayout });
  const hasSelected = ctx.selected !== null && ids.includes(ctx.selected);
  return (
    <div
      ref={setNodeRef}
      role="button"
      tabIndex={ctx.editLayout ? -1 : 0}
      data-zone={zone}
      onClick={() => ctx.onTap(zone)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          ctx.onTap(zone);
        }
      }}
      className={cn(
        "flex min-h-11 flex-wrap content-start items-start gap-1.5 rounded-lg p-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        !ctx.editLayout && "cursor-pointer hover:bg-foreground/5",
        isOver && "bg-primary/20 ring-2 ring-primary",
        ctx.selected && !ctx.editLayout && !hasSelected && "ring-1 ring-primary/40 ring-dashed",
        className,
      )}
    >
      {ids.map((id) => (
        <DraggableChip key={id} id={`${zone}|${id}`} data={{ userId: id, from: zone }}>
          <Chip person={ctx.people.get(id)} onRemove={ctx.editLayout ? undefined : () => ctx.onRemove(zone, id)} />
        </DraggableChip>
      ))}
      {ids.length === 0 && (
        <span className={cn("flex h-8 items-center px-1.5 text-xs text-muted-foreground/70", compact && "sr-only")}>
          {ctx.editLayout ? "Empty" : "Drop or tap to add"}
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

function GridEditor({
  data,
  update,
  ctx,
  sections,
  gridSection,
}: {
  data: AllocationData;
  update: (d: AllocationData) => void;
  ctx: ZoneCtx;
  sections: SectionRef[];
  gridSection: SectionRef | null;
}) {
  const { roles, rows } = data.grid;
  const edit = ctx.editLayout;
  const setGrid = (grid: Partial<AllocationData["grid"]>) => update({ ...data, grid: { ...data.grid, ...grid } });

  return (
    <section className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
        <h2 className="text-lg font-bold tracking-wide uppercase">{gridSection?.name ?? "Show slots"}</h2>
        {edit && (
          <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            Table is for
            <select
              className="h-8 rounded-lg border bg-background px-2 text-sm"
              value={data.grid.sectionId ?? ""}
              onChange={(e) => setGrid({ sectionId: e.target.value || null })}
            >
              <option value="">No section</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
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
                <td className="bg-[#37474F]/25 px-3 py-2 align-top font-medium">
                  {edit ? (
                    <InlineLabel
                      value={row.label}
                      ariaLabel="Slot name"
                      onChange={(label) => setGrid({ rows: rows.map((r) => (r.id === row.id ? { ...r, label } : r)) })}
                    />
                  ) : (
                    <span>
                      {ri + 1}. {row.label}
                    </span>
                  )}
                </td>
                {roles.map((role, i) => {
                  const cell = row.cells[role.id];
                  const zone: ZoneId = `cell:${row.id}:${role.id}`;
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
                rows: [...rows, { id: newId(), label: "New slot", cells: Object.fromEntries(roles.map((r) => [r.id, [] as string[]])) }],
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
  placed,
  title,
  onToggle,
}: {
  zone: ZoneId | null;
  onClose: () => void;
  data: AllocationData;
  staff: StaffMember[];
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
                  {s.role === "TL" && <span className="rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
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
  data,
  previous,
  staff,
  sections,
}: {
  data: AllocationData;
  previous: Props["previous"];
  staff: StaffMember[];
  sections: SectionRef[];
}) {
  const issues = useMemo(() => checkRules(data, previous?.data ?? null, staff, sections), [data, previous, staff, sections]);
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
  staff: StaffMember[];
  sections: SectionRef[];
  onSaveAvailability: (data: AllocationData) => void;
  onApply: (data: AllocationData, conflicts: number) => void;
};

function AutoDialog(props: AutoProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-2xl">
        {props.open && <AutoForm {...props} />}
      </DialogContent>
    </Dialog>
  );
}

type Mark = "yes" | "no";

/** Step 1: the TL marks everyone available / not available. Step 2: chooses each member's area. Then the Lobby is filled by the rules. */
function AutoForm({ date, data, previous, history, staff, sections, onApply, onSaveAvailability }: AutoProps) {
  const lounge = findLounge(sections);
  const gold = findGold(sections);
  const lobbyId = data.grid.sectionId;
  const lobbySection = sections.find((s) => s.id === lobbyId);
  // Areas offered: Lobby, Gold, Lounge first, then any other section (e.g. Kitchen).
  const areaSections = [lobbySection, gold, lounge, ...sections.filter((s) => s.id !== lobbyId && s.id !== gold?.id && s.id !== lounge?.id)].filter(
    (s): s is SectionRef => Boolean(s),
  );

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
    for (const s of areaSections) for (const id of data.teams[s.id] ?? []) m.set(id, s.id);
    if (lobbyId) for (const row of data.grid.rows) for (const ids of Object.values(row.cells)) for (const id of ids ?? []) m.set(id, lobbyId);
    return m;
  });

  const available = staff.filter((s) => marks.get(s.id) === "yes");
  const leave = staff.filter((s) => marks.get(s.id) === "no").map((s) => s.id);
  const areaOf = (id: string) => (marks.get(id) === "yes" ? area.get(id) : undefined);
  const areas: Areas = {
    lobby: available.filter((s) => areaOf(s.id) === lobbyId).map((s) => s.id),
    gold: gold ? available.filter((s) => areaOf(s.id) === gold.id).map((s) => s.id) : [],
    lounge: lounge ? available.filter((s) => areaOf(s.id) === lounge.id).map((s) => s.id) : [],
    other: Object.fromEntries(
      areaSections
        .filter((s) => s.id !== lobbyId && s.id !== gold?.id && s.id !== lounge?.id)
        .map((s) => [s.id, available.filter((p) => areaOf(p.id) === s.id).map((p) => p.id)]),
    ),
  };
  const common = {
    staff,
    available: available.map((s) => s.id),
    leave,
    previous: previous?.data ?? null,
    history: history.map((h) => h.data),
    sections,
    seed: date,
  };
  const result = useMemo(
    () => (step === "areas" ? autoAllocate({ ...common, current: data, areas }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `common`/`areas` derive from these
    [step, marks, area, data, previous, history, staff, sections, date],
  );

  const yesterday = (id: string): string | null => {
    if (!previous) return null;
    const d = previous.data;
    for (const s of areaSections) if ((d.teams[s.id] ?? []).includes(id) && s.id !== d.grid.sectionId) return s.name;
    for (const row of d.grid.rows) for (const ids of Object.values(row.cells)) if (ids?.includes(id)) return lobbySection?.name ?? "Lobby";
    return d.grid.sectionId && (d.teams[d.grid.sectionId] ?? []).includes(id) ? (lobbySection?.name ?? "Lobby") : null;
  };
  const tl = (id: string) => staff.find((s) => s.id === id)?.role === "TL";
  const warnings: string[] = [];
  if (lounge) {
    const l = areas.lounge;
    if (l.filter(tl).length !== 1) warnings.push(`Rule: the Lounge has exactly one TL (now ${l.filter(tl).length}).`);
    if (l.length !== 2) warnings.push(`Rule: the Lounge has 2 people, a TL and one other (now ${l.length}).`);
    for (const id of l) if (previous && (previous.data.teams[lounge.id] ?? []).includes(id)) warnings.push(`Rule: ${staff.find((s) => s.id === id)?.fullName} was in the Lounge yesterday.`);
  }
  if (areas.lobby.filter(tl).length !== 1) warnings.push(`Rule: the Lobby has exactly one TL (now ${areas.lobby.filter(tl).length}).`);

  const setMark = (id: string, mark: Mark) => setMarks((prev) => new Map(prev).set(id, mark));
  const saveAvailability = () => {
    const off = new Set(leave);
    const strip = (ids: string[]) => ids.filter((id) => !off.has(id));
    onSaveAvailability({
      ...data,
      available: available.map((s) => s.id),
      leave,
      teams: Object.fromEntries(Object.entries(data.teams).map(([k, v]) => [k, strip(v)])),
      grid: { ...data.grid, rows: data.grid.rows.map((r) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).map(([k, v]) => [k, v === null ? null : strip(v)])) })) },
      duties: data.duties.map((d) => ({ ...d, userIds: strip(d.userIds) })),
    });
  };

  if (step === "availability") {
    const marked = staff.filter((s) => marks.has(s.id)).length;
    return (
      <>
        <DialogHeader>
          <DialogTitle>Availability · {formatDateLong(date)}</DialogTitle>
          <DialogDescription>Mark every member. Auto allocation starts once everyone is marked.</DialogDescription>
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
          <ul className="divide-y rounded-xl border">
            {staff.map((s) => {
              const m = marks.get(s.id);
              return (
                <li key={s.id} className="flex items-center gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {s.fullName} {s.role === "TL" && <span className="ml-1 rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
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
                      className={cn("h-9 rounded-lg border px-3 text-sm", m === "no" ? "border-destructive bg-destructive/15 text-destructive" : "text-muted-foreground")}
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
          <Button size="lg" disabled={!allMarked} onClick={() => setStep("areas")}>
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
        <DialogTitle>Areas · {formatDateLong(date)}</DialogTitle>
        <DialogDescription>
          Choose where each available member works. The Lobby slots and counters are then filled by the duty rules
          {previous ? `, rotating from ${formatDate(previous.businessDate)}` : ""}.
        </DialogDescription>
      </DialogHeader>
      <div className="-mx-1 min-h-0 overflow-y-auto px-1">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          {areaSections.map((s) => (
            <span key={s.id} className="rounded-full border px-2.5 py-1 text-xs">
              {s.name} · {available.filter((p) => area.get(p.id) === s.id).length}
            </span>
          ))}
          {unassigned > 0 && <span className="text-xs text-warning">{unassigned} not chosen</span>}
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() => {
              const suggestion = suggestAreas({ ...common, current: data });
              const next = new Map(area);
              for (const id of suggestion.lobby) if (lobbyId) next.set(id, lobbyId);
              for (const id of suggestion.gold) if (gold) next.set(id, gold.id);
              for (const id of suggestion.lounge) if (lounge) next.set(id, lounge.id);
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
                <span className="min-w-0 flex-1 truncate font-medium">
                  {s.fullName}
                  {s.role === "TL" && <span className="ml-1 rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
                  {was && <span className="ml-2 text-xs font-normal text-muted-foreground">yesterday: {was}</span>}
                </span>
                <div role="radiogroup" aria-label={`${s.fullName} area`} className="flex shrink-0 gap-1">
                  {areaSections.map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      role="radio"
                      aria-checked={area.get(s.id) === sec.id}
                      onClick={() => setArea((prev) => new Map(prev).set(s.id, sec.id))}
                      className={cn(
                        "h-9 rounded-lg border px-2.5 text-sm",
                        area.get(s.id) === sec.id ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
                      )}
                    >
                      {sec.name}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
        {staff.some((s) => marks.get(s.id) === "no") && (
          <p className="mt-2 text-xs text-muted-foreground">
            Not available: {staff.filter((s) => marks.get(s.id) === "no").map((s) => s.fullName).join(", ")}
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
            onApply(result.data, checkRules(result.data, previous?.data ?? null, staff, sections).length);
          }}
        >
          <Sparkles /> Allocate
        </Button>
      </DialogFooter>
    </>
  );
}
