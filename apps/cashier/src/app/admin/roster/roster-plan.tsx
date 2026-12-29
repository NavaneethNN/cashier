"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, ChevronLeft, ChevronRight, CopyPlus, Download, Eraser, Loader2, Pin, Repeat } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { rosterRangeTool, setRosterDays } from "@/actions/roster";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import type { RosterRange } from "@/lib/data/roster";
import { addDays, formatDate } from "@kg/core/dates";
import { datesBetween, dayHeading, displayName, MAX_RANGE_DAYS, type PlanCell, planGroups, sectionTone, sharedNames, weekStart } from "@/lib/roster";
import { colorOf, shiftHours, WEEK_OFF } from "@/lib/shifts";
import { startNavigationProgress } from "@/components/navigation-progress";

type Props = {
  today: string;
  from: string;
  to: string;
  /** The days that can be changed (yesterday … two months ahead); others are shown read-only. */
  minDate: string;
  maxDate: string;
  range: RosterRange;
};

type Person = RosterRange["staff"][number];
type Editing = { person: Person; date: string };

/**
 * Plan dates: the roster for a range of days as one clear table (staff × dates,
 * grouped by section), with range tools (copy previous day, repeat the week
 * before, copy a day, clear), editing one cell / a whole row, and a PDF.
 */
export function RosterPlan({ today, from, to, minDate, maxDate, range }: Props) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [tool, setTool] = useState<null | "repeat-week" | "copy-day" | "clear">(null);
  const [fromText, setFromText] = useState(from);
  const [toText, setToText] = useState(to);
  const { dates, staff, sections, shifts, cells } = range;
  const days = dates.length;

  const go = (f: string, t: string) => {
    startNavigationProgress();
    router.push(`/admin/roster?view=plan&from=${f}&to=${t}`);
  };
  const { canEdit } = usePermit();
  const editable = (d: string) => canEdit && d >= minDate && d <= maxDate;
  const editableDates = dates.filter(editable);
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const shared = useMemo(() => sharedNames(staff), [staff]);
  const groups = useMemo(
    () =>
      planGroups(
        staff,
        sections.map((s) => s.id),
        cells,
      ),
    [staff, sections, cells],
  );

  // Per day: how many work, and how many still need a section or shift.
  const perDay = dates.map((_, i) => {
    let working = 0;
    let missing = 0;
    for (const p of staff) {
      const c = cells[p.id][i];
      if (c.shift === WEEK_OFF) continue;
      if (c.section && c.shift) working++;
      else missing++;
    }
    return { working, missing };
  });
  const missingTotal = perDay.reduce((n, d, i) => n + (dates[i] >= minDate && dates[i] <= maxDate ? d.missing : 0), 0);

  const presets = [
    { label: "This week", f: weekStart(today), t: addDays(weekStart(today), 6) },
    { label: "Next week", f: addDays(weekStart(today), 7), t: addDays(weekStart(today), 13) },
    { label: "Next 7 days", f: today, t: addDays(today, 6) },
    { label: "Next 14 days", f: today, t: addDays(today, 13) },
  ];

  const runTool = (name: "previous-day" | "repeat-week" | "copy-day" | "clear", extra: { source?: string; overwrite?: boolean } = {}) =>
    startBusy(async () => {
      const f = editableDates[0];
      const t = editableDates.at(-1);
      if (!f || !t) return void toast.error("None of these days can be changed any more.");
      const res = await rosterRangeTool({ from: f, to: t, tool: name, ...extra }).catch(() => null);
      if (!res) return void toast.error("Could not reach the server. Try again.");
      if (!res.ok) return void toast.error(res.error);
      const n = res.data?.changed ?? 0;
      toast.success(name === "clear" ? "Cleared" : n === 0 ? "No changes" : `${n} ${n === 1 ? "entry" : "entries"} filled`);
      setTool(null);
      router.refresh();
    });

  const label = (p: Person) => displayName(p, shared);

  return (
    <div className="space-y-4">
      {/* ---------- dates ---------- */}
      <section className="space-y-3 rounded-2xl border bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="mr-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label="Earlier" onClick={() => go(addDays(from, -days), addDays(to, -days))}>
              <ChevronLeft />
            </Button>
            <div className="px-1">
              <p className="leading-tight font-semibold" data-testid="plan-range">
                {formatDate(from)} – {formatDate(to)}
              </p>
              <p className="text-xs text-muted-foreground">
                {days} {days === 1 ? "day" : "days"}
              </p>
            </div>
            <Button variant="ghost" size="icon" aria-label="Later" onClick={() => go(addDays(from, days), addDays(to, days))}>
              <ChevronRight />
            </Button>
          </div>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!fromText || !toText) return;
              if (toText < fromText) return void toast.error("The end date is before the start date.");
              if (datesBetween(fromText, toText).length > MAX_RANGE_DAYS) return void toast.error(`Pick at most ${MAX_RANGE_DAYS} days.`);
              go(fromText, toText);
            }}
          >
            <label className="grid gap-0.5 text-xs text-muted-foreground">
              From
              <input
                type="date"
                value={fromText}
                onChange={(e) => setFromText(e.target.value)}
                className="h-9 rounded-lg border bg-background px-2 text-sm text-foreground"
                data-testid="plan-from"
              />
            </label>
            <label className="grid gap-0.5 text-xs text-muted-foreground">
              To
              <input
                type="date"
                value={toText}
                onChange={(e) => setToText(e.target.value)}
                className="h-9 rounded-lg border bg-background px-2 text-sm text-foreground"
                data-testid="plan-to"
              />
            </label>
            <Button type="submit" variant="outline" className="h-9" data-testid="plan-show">
              Show
            </Button>
          </form>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => go(p.f, p.t)}
              aria-pressed={from === p.f && to === p.t}
              className={cn(
                "h-8 rounded-full border px-3 text-xs font-medium",
                from === p.f && to === p.t ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      </section>

      {/* ---------- tools ---------- */}
      <section className="flex flex-wrap items-center gap-2" aria-label="Fill these days">
        {canEdit && (
          <>
            <Button
              variant="outline"
              disabled={busy || editableDates.length === 0}
              onClick={() => runTool("previous-day")}
              data-testid="plan-previous-day"
              title="Fill unassigned staff from their last working day"
            >
              {busy ? <Loader2 className="animate-spin" /> : <CopyPlus />} Copy previous day
            </Button>
            <Button
              variant="outline"
              disabled={busy || editableDates.length === 0}
              onClick={() => setTool("repeat-week")}
              data-testid="plan-repeat-week"
              title="Copy the same weekday from the previous week"
            >
              <Repeat /> Repeat the week before
            </Button>
            <Button variant="outline" disabled={busy || editableDates.length === 0} onClick={() => setTool("copy-day")} data-testid="plan-copy-day">
              <CalendarPlus /> Copy a day to all these days
            </Button>
            <Button variant="outline" disabled={busy || editableDates.length === 0} onClick={() => setTool("clear")} data-testid="plan-clear">
              <Eraser /> Clear
            </Button>
          </>
        )}
        <a
          href={`/api/admin/roster/pdf?from=${from}&to=${to}`}
          className="ml-auto inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          data-testid="plan-pdf"
        >
          <Download className="size-4" /> Download PDF
        </a>
      </section>

      {missingTotal > 0 && (
        <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning" data-testid="plan-missing">
          {missingTotal} {missingTotal === 1 ? "entry still needs" : "entries still need"} a section or shift (<b>?</b>).
        </p>
      )}

      {/* ---------- the table ---------- */}
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full border-collapse text-sm" data-testid="plan-table">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="sticky left-0 z-20 min-w-[10rem] border-r bg-muted px-3 py-2 text-left font-semibold">Staff</th>
              {dates.map((d) => {
                const h = dayHeading(d);
                const weekend = h.weekday === "Sat" || h.weekday === "Sun";
                return (
                  <th
                    key={d}
                    className={cn(
                      "min-w-[6.5rem] border-r px-2 py-1.5 text-center font-semibold",
                      d === today && "bg-primary/15 text-primary",
                      weekend && d !== today && "bg-muted",
                    )}
                  >
                    <span className="block text-xs font-medium uppercase">{h.weekday}</span>
                    {h.day}
                    {d === today && <span className="block text-[10px] font-medium">Today</span>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const s = g.sectionId ? sectionById.get(g.sectionId) : null;
              const tone = s ? sectionTone(s.slug) : null;
              return [
                <tr key={`h-${g.sectionId ?? "none"}`} className={cn("border-b", tone?.soft ?? "bg-muted/40")}>
                  <th colSpan={days + 1} className="sticky left-0 px-3 py-1.5 text-left text-xs font-bold tracking-wider uppercase">
                    <span className="inline-flex items-center gap-1.5">
                      {tone && <span className={cn("size-2.5 rounded-full", tone.dot)} aria-hidden />}
                      {s ? s.name : "No section"} · {g.people.length}
                    </span>
                  </th>
                </tr>,
                ...g.people.map((p) => (
                  <tr key={p.id} className="border-b last:border-b-0" data-testid="plan-row">
                    <th scope="row" className="sticky left-0 z-10 border-r bg-card px-3 py-1.5 text-left font-medium">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate">{label(p)}</span>
                        {p.role === "TL" && <span className="rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
                      </span>
                      <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                        <span className="font-mono">{p.code}</span>
                        {range.permanent[p.id]?.length ? (
                          <span className="inline-flex items-center gap-0.5 text-emerald-700">
                            <Pin className="size-3" /> Kitchen
                          </span>
                        ) : null}
                      </span>
                    </th>
                    {dates.map((d, i) => (
                      <td key={d} className={cn("border-r p-1", d === today && "bg-primary/5")}>
                        <Cell
                          cell={cells[p.id][i]}
                          sectionName={(id) => sectionById.get(id)?.name ?? "?"}
                          sectionSlug={(id) => sectionById.get(id)?.slug ?? ""}
                          shiftName={(id) => shiftById.get(id)?.name ?? "?"}
                          editable={editable(d)}
                          onEdit={() => setEditing({ person: p, date: d })}
                          testId={`plan-cell-${p.code}-${d}`}
                        />
                      </td>
                    ))}
                  </tr>
                )),
              ];
            })}
            {staff.length === 0 && (
              <tr>
                <td colSpan={days + 1} className="p-8 text-center text-muted-foreground">
                  No staff
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t bg-muted/40 text-xs">
              <th className="sticky left-0 z-10 border-r bg-muted px-3 py-1.5 text-left font-medium">Working</th>
              {perDay.map((c, i) => (
                <td key={dates[i]} className="border-r px-2 py-1.5 text-center tabular-nums">
                  <b>{c.working}</b>
                  {c.missing > 0 && <span className="block text-warning">{c.missing} not set</span>}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>

      {/* ---------- legend ---------- */}
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground" data-testid="plan-legend">
        {shifts
          .filter((s) => s.isActive)
          .map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5">
              <span className={cn("size-2 rounded-full", colorOf(s.color).dot)} aria-hidden />
              <b className="text-foreground">{s.name}</b> {shiftHours(s)}
            </span>
          ))}
        <span className="inline-flex items-center gap-1">
          <Pin className="size-3 text-emerald-700" /> Kitchen every day (permanent)
        </span>
      </div>

      {editing && (
        <CellEditor
          key={`${editing.person.id}:${editing.date}`}
          editing={editing}
          cell={cells[editing.person.id][dates.indexOf(editing.date)]}
          sections={sections}
          shifts={shifts.filter((s) => s.isActive)}
          editableDates={editableDates}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}

      <RepeatWeekDialog
        open={tool === "repeat-week"}
        onClose={() => setTool(null)}
        pending={busy}
        onRun={(overwrite) => runTool("repeat-week", { overwrite })}
      />
      <CopyDayDialog
        open={tool === "copy-day"}
        onClose={() => setTool(null)}
        pending={busy}
        defaultSource={addDays(editableDates[0] ?? from, -1)}
        minDate={addDays(today, -60)}
        maxDate={maxDate}
        onRun={(source, overwrite) => runTool("copy-day", { source, overwrite })}
      />
      <ConfirmDialog
        open={tool === "clear"}
        onOpenChange={(o) => !o && setTool(null)}
        title={`Clear ${editableDates.length === 1 ? formatDate(editableDates[0] ?? from) : `${formatDate(editableDates[0] ?? from)} – ${formatDate(editableDates.at(-1) ?? to)}`}?`}
        description="All assignments on these days are removed."
        confirmLabel="Clear these days"
        destructive
        pending={busy}
        onConfirm={() => runTool("clear")}
      />
    </div>
  );
}

/** One person on one day: section (coloured) and shift, Week off, or ? when something is missing. */
function Cell({
  cell,
  sectionName,
  sectionSlug,
  shiftName,
  editable,
  onEdit,
  testId,
}: {
  cell: PlanCell;
  sectionName: (id: string) => string;
  sectionSlug: (id: string) => string;
  shiftName: (id: string) => string;
  editable: boolean;
  onEdit: () => void;
  testId: string;
}) {
  const off = cell.shift === WEEK_OFF;
  const tone = cell.section ? sectionTone(sectionSlug(cell.section)) : null;
  const empty = !off && !cell.section && !cell.shift;
  const content = off ? (
    <span className="font-semibold text-destructive">Week off</span>
  ) : empty ? (
    <span className="text-muted-foreground/60">–</span>
  ) : (
    <>
      <span className={cn("flex items-center justify-center gap-1 font-semibold", tone?.chip, !cell.section && "text-warning")}>
        {cell.byDefault && <Pin className="size-3" aria-label="Every day" />}
        {cell.section ? sectionName(cell.section) : "? section"}
      </span>
      <span className={cn("block text-xs", cell.shift ? "text-foreground/80" : "font-medium text-warning")}>
        {cell.shift ? shiftName(cell.shift) : "? shift"}
      </span>
    </>
  );
  const cls = cn(
    "flex min-h-11 w-full flex-col items-center justify-center rounded-md border px-1 py-1 text-center leading-tight",
    off ? "border-destructive/30 bg-destructive/10" : tone ? tone.soft : empty ? "border-dashed" : "border-warning/50 bg-warning/10",
  );
  if (!editable) {
    return (
      <div className={cn(cls, "opacity-70")} data-testid={testId}>
        {content}
      </div>
    );
  }
  return (
    <button type="button" onClick={onEdit} className={cn(cls, "transition hover:ring-2 hover:ring-primary/40")} data-testid={testId}>
      {content}
    </button>
  );
}

/** Change one person: this day, every day shown, or every same weekday shown. */
function CellEditor({
  editing,
  cell,
  sections,
  shifts,
  editableDates,
  onClose,
  onSaved,
}: {
  editing: Editing;
  cell: PlanCell;
  sections: RosterRange["sections"];
  shifts: RosterRange["shifts"];
  editableDates: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { person, date } = editing;
  const [section, setSection] = useState<string | null>(cell.section);
  const [shift, setShift] = useState<string | null>(cell.shift);
  const [pending, start] = useTransition();
  const h = dayHeading(date);
  const sameWeekday = editableDates.filter((d) => dayHeading(d).weekday === h.weekday);
  const off = shift === WEEK_OFF;

  const save = (dates: string[]) =>
    start(async () => {
      const res = await setRosterDays({ userId: person.id, dates, section: off ? null : section, shift }).catch(() => null);
      if (!res) return void toast.error("Could not reach the server. Try again.");
      if (!res.ok) return void toast.error(res.error);
      toast.success(dates.length === 1 ? `Saved ${person.fullName} for ${h.weekday} ${h.day}.` : `Saved ${person.fullName} for ${dates.length} days.`);
      onSaved();
    });

  const chip = (on: boolean) =>
    cn("h-10 rounded-lg border px-3 text-sm font-medium", on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted");

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="plan-editor">
        <DialogHeader>
          <DialogTitle>
            {person.fullName} · {h.weekday} {h.day}
          </DialogTitle>
          <DialogDescription>Nobody can be in two sections at the same time. Choosing Kitchen keeps them in the Kitchen every day.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Section</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Section">
              {sections.map((s) => {
                const tone = sectionTone(s.slug);
                const on = !off && section === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={off}
                    onClick={() => setSection(on ? null : s.id)}
                    className={cn(
                      "h-10 min-w-[5rem] rounded-lg border px-3 text-sm font-medium disabled:opacity-40",
                      on ? tone.on : cn("bg-card hover:bg-muted", tone.chip),
                    )}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Shift</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Shift">
              {shifts.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={shift === s.id}
                  onClick={() => setShift(shift === s.id ? null : s.id)}
                  className={chip(shift === s.id)}
                >
                  {s.name} <span className="text-xs opacity-70">{shiftHours(s)}</span>
                </button>
              ))}
              <button
                type="button"
                role="radio"
                aria-checked={off}
                onClick={() => setShift(off ? null : WEEK_OFF)}
                className={cn(
                  "h-10 rounded-lg border px-3 text-sm font-medium",
                  off ? "border-destructive bg-destructive text-white" : "bg-card text-destructive hover:bg-muted",
                )}
              >
                Week off
              </button>
            </div>
          </div>
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <Button size="lg" className="w-full" disabled={pending} onClick={() => save([date])} data-testid="plan-save-day">
            {pending && <Loader2 className="animate-spin" />} Save for {h.weekday} {h.day}
          </Button>
          {sameWeekday.length > 1 && (
            <Button size="lg" variant="outline" className="w-full" disabled={pending} onClick={() => save(sameWeekday)} data-testid="plan-save-weekday">
              Save for every {h.weekday} shown ({sameWeekday.length})
            </Button>
          )}
          {editableDates.length > 1 && (
            <Button size="lg" variant="outline" className="w-full" disabled={pending} onClick={() => save(editableDates)} data-testid="plan-save-all">
              Save for all {editableDates.length} days shown
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OverwriteChoice({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="grid gap-1.5 text-sm" role="radiogroup" aria-label="What to change">
      {[
        { v: false, t: "Fill unassigned only" },
        { v: true, t: "Replace all" },
      ].map((o) => (
        <label
          key={String(o.v)}
          className={cn("flex cursor-pointer items-start gap-2 rounded-lg border p-2.5", value === o.v && "border-primary bg-primary/5")}
        >
          <input type="radio" className="mt-1" checked={value === o.v} onChange={() => onChange(o.v)} />
          <span>
            <span className="font-medium">{o.t}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

function RepeatWeekDialog({ open, onClose, pending, onRun }: { open: boolean; onClose: () => void; pending: boolean; onRun: (overwrite: boolean) => void }) {
  const [overwrite, setOverwrite] = useState(false);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Repeat the week before?"
      description="Copies the same weekday from the previous week."
      confirmLabel="Repeat"
      pending={pending}
      onConfirm={() => onRun(overwrite)}
    >
      <OverwriteChoice value={overwrite} onChange={setOverwrite} />
    </ConfirmDialog>
  );
}

function CopyDayDialog({
  open,
  onClose,
  pending,
  defaultSource,
  minDate,
  maxDate,
  onRun,
}: {
  open: boolean;
  onClose: () => void;
  pending: boolean;
  defaultSource: string;
  minDate: string;
  maxDate: string;
  onRun: (source: string, overwrite: boolean) => void;
}) {
  const [source, setSource] = useState(defaultSource);
  const [overwrite, setOverwrite] = useState(false);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Copy a day to all these days"
      confirmLabel="Copy"
      pending={pending}
      onConfirm={() => source && onRun(source, overwrite)}
    >
      <label className="grid gap-1 text-sm">
        <span className="text-xs font-medium text-muted-foreground">Day to copy</span>
        <input
          type="date"
          value={source}
          min={minDate}
          max={maxDate}
          onChange={(e) => setSource(e.target.value)}
          className="h-10 rounded-lg border bg-background px-2"
          data-testid="plan-copy-source"
        />
      </label>
      <OverwriteChoice value={overwrite} onChange={setOverwrite} />
    </ConfirmDialog>
  );
}
