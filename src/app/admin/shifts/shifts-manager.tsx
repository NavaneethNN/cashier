"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Banknote, Boxes, Clock, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { cn } from "cn";
import { deleteShift, saveShift, setShiftActive, type ShiftInput } from "@/actions/shifts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useAction } from "@/hooks/use-action";
import { BUSINESS_DAY_START_HOUR, formatDate, formatTime } from "@/lib/dates";
import {
  clockValue,
  closeRule,
  closesAt,
  colorOf,
  formatClock,
  formatDuration,
  parseClock,
  SHIFT_COLOR_IDS,
  SHIFT_COLORS,
  shiftHours,
  shiftInfo,
  shiftLength,
  SHIFTS,
  type Shift,
  type WorkShift,
} from "@/lib/shifts";

type Usage = Record<string, { days: number; last: string | null }>;

const CASH_NONE = `At the end of the business day (${formatClock(BUSINESS_DAY_START_HOUR * 60)})`;
const STOCK_NONE = "No limit";

/** "Closes …" choices (minutes after the shift ends; "" for none). */
const CLOSE_MINUTES = [0, 30, 60, 90, 120, 180, 240, 360, 480, 720];
const closeLabel = (m: number) => (m === 0 ? "When the shift ends" : `${formatDuration(m)} after the shift ends`);

export function ShiftsManager({ shifts, usage, today }: { shifts: WorkShift[]; usage: Usage; today: string }) {
  const [editing, setEditing] = useState<WorkShift | "new" | null>(null);
  const active = shifts.filter((s) => s.isActive);
  const archived = shifts.filter((s) => !s.isActive);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {active.length} in use{archived.length ? ` · ${archived.length} archived` : ""}. Changes apply to every day the shift is on the roster,
          today included.
        </p>
        <Button onClick={() => setEditing("new")} data-testid="shift-add">
          <Plus /> Add shift
        </Button>
      </div>

      <ul className="grid gap-3 md:grid-cols-2" data-testid="shift-list">
        {active.map((s) => (
          <ShiftCard key={s.id} shift={s} usage={usage[s.id]} today={today} onEdit={() => setEditing(s)} />
        ))}
      </ul>

      {archived.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">Archived: not offered on the roster</h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {archived.map((s) => (
              <ShiftCard key={s.id} shift={s} usage={usage[s.id]} today={today} onEdit={() => setEditing(s)} />
            ))}
          </ul>
        </section>
      )}

      <HowItWorks />

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          {editing !== null && <ShiftForm shift={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ShiftCard({ shift: s, usage, today, onEdit }: { shift: WorkShift; usage?: { days: number; last: string | null }; today: string; onEdit: () => void }) {
  const toggle = useAction(setShiftActive);
  const remove = useAction(deleteShift);
  const [confirm, setConfirm] = useState(false);
  const cashAt = closesAt(s, today, "cash");
  const stockAt = closesAt(s, today, "stock");
  const slug = s.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return (
    <li className={cn("rounded-2xl border bg-card p-4", !s.isActive && "opacity-75")} data-testid={`shift-${slug}`}>
      <div className="flex items-start gap-3">
        <span className={cn("mt-1.5 size-3 shrink-0 rounded-full", colorOf(s.color).dot)} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {s.name}
            <span className="rounded bg-muted px-1 text-[10px] font-bold text-muted-foreground">{s.shortName}</span>
            {!s.isActive && <Badge variant="secondary">Archived</Badge>}
          </p>
          <p className="text-sm tabular-nums" data-testid={`shift-hours-${slug}`}>
            {shiftHours(s)}
            <span className="text-muted-foreground">
              {" "}
              · {formatDuration(shiftLength(s))}
              {s.endMinute <= s.startMinute ? " · ends next day" : ""}
            </span>
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onEdit} data-testid={`shift-edit-${slug}`}>
          <Pencil /> Edit
        </Button>
      </div>

      <dl className="mt-3 grid gap-2 text-sm">
        <Rule icon={Clock} label="Works as">
          {shiftInfo(s.worksAs).label} <span className="text-muted-foreground">· {shiftInfo(s.worksAs).note}</span>
        </Rule>
        <Rule icon={Banknote} label="Cash declaration closes" testId={`shift-cash-${slug}`}>
          {s.cashCloseMinutes === null ? CASH_NONE.toLowerCase() : closeRule(s.cashCloseMinutes, "")}
          {cashAt && <span className="text-muted-foreground"> · today {formatTime(cashAt)}</span>}
        </Rule>
        <Rule icon={Boxes} label="Stock entry closes" testId={`shift-stock-${slug}`}>
          {closeRule(s.stockCloseMinutes, "no limit")}
          {stockAt && <span className="text-muted-foreground"> · today {formatTime(stockAt)}</span>}
        </Rule>
      </dl>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <p className="text-xs text-muted-foreground">
          {usage ? `On the roster ${usage.days} time${usage.days === 1 ? "" : "s"}, last ${formatDate(usage.last ?? "")}` : "Not used on the roster yet"}
        </p>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={toggle.pending}
            data-testid={`shift-${s.isActive ? "archive" : "restore"}-${slug}`}
            onClick={() => toggle.run({ id: s.id, active: !s.isActive })}
          >
            {toggle.pending ? <Loader2 className="animate-spin" /> : s.isActive ? <Archive /> : <ArchiveRestore />}
            {s.isActive ? "Archive" : "Bring back"}
          </Button>
          {!usage && (
            <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirm(true)} data-testid={`shift-delete-${slug}`}>
              <Trash2 /> Delete
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete the ${s.name} shift?`}
        description="It has never been on the roster, so nothing else changes."
        confirmLabel="Delete"
        destructive
        pending={remove.pending}
        onConfirm={async () => {
          if (await remove.run({ id: s.id })) setConfirm(false);
        }}
      />
    </li>
  );
}

function Rule({ icon: Icon, label, testId, children }: { icon: typeof Clock; label: string; testId?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div>
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd data-testid={testId}>{children}</dd>
      </div>
    </div>
  );
}

function HowItWorks() {
  return (
    <details className="rounded-2xl border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium">How shifts are used</summary>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted-foreground">
        <li>The Daily Roster offers every shift in use. Archived shifts stay on the days they are already on, so past rosters keep their names.</li>
        <li>
          <b className="text-foreground">Works as</b> decides the stock closing staff count (Morning or Evening; a Mid-type shift goes by the time of day)
          and the duty slots they can be put in. A TL on a Mid-type shift can fill every slot.
        </li>
        <li>
          <b className="text-foreground">Cash declaration</b> opens when the shift starts and closes as set here. Without a limit it stays open until the
          business day ends at {formatClock(BUSINESS_DAY_START_HOUR * 60)}. A late shift (e.g. ending at 3 AM) can still declare after 4 AM if its window runs past it. On Cash &amp; Card you
          can reopen it for someone who missed it.
        </li>
        <li>
          <b className="text-foreground">Stock entry</b> (counts, receipts and rejections) closes as set here for staff on the shift. The admin can
          still correct counts.
        </li>
        <li>Times are India time. An end time at or before the start time is on the next day.</li>
      </ul>
    </details>
  );
}

type FormState = {
  name: string;
  shortName: string;
  start: string;
  end: string;
  worksAs: Shift;
  color: string;
  cash: string;
  stock: string;
};

const minutesOf = (v: string) => (v === "" ? null : Number(v));

function ShiftForm({ shift, onClose }: { shift: WorkShift | null; onClose: () => void }) {
  const [f, setF] = useState<FormState>(() =>
    shift
      ? {
          name: shift.name,
          shortName: shift.shortName,
          start: clockValue(shift.startMinute),
          end: clockValue(shift.endMinute),
          worksAs: shift.worksAs,
          color: shift.color,
          cash: shift.cashCloseMinutes === null ? "" : String(shift.cashCloseMinutes),
          stock: shift.stockCloseMinutes === null ? "" : String(shift.stockCloseMinutes),
        }
      : { name: "", shortName: "", start: "09:00", end: "18:00", worksAs: "MORNING", color: "sky", cash: "120", stock: "" },
  );
  const action = useAction(saveShift);
  const e = action.fieldErrors;
  const set = (patch: Partial<FormState>) => setF((x) => ({ ...x, ...patch }));
  const start = parseClock(f.start);
  const end = parseClock(f.end);
  const length = start !== null && end !== null && start !== end ? shiftLength({ startMinute: start, endMinute: end }) : null;
  const cashMinutes = minutesOf(f.cash);
  const stockMinutes = minutesOf(f.stock);
  const choices = (current: number | null) => (current === null || CLOSE_MINUTES.includes(current) ? CLOSE_MINUTES : [...CLOSE_MINUTES, current].sort((a, b) => a - b));

  return (
    <form
      className="grid gap-4"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const input: ShiftInput = {
          id: shift?.id,
          name: f.name,
          shortName: f.shortName,
          start: f.start,
          end: f.end,
          worksAs: f.worksAs,
          color: f.color,
          cashCloseMinutes: cashMinutes,
          stockCloseMinutes: stockMinutes,
        };
        if (await action.run(input)) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>{shift ? `Edit ${shift.name}` : "Add a shift"}</DialogTitle>
        <DialogDescription>
          {shift ? "Changes apply to every day this shift is on the roster, today included." : "It is offered on the Daily Roster as soon as you save."}
        </DialogDescription>
      </DialogHeader>

      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <Field label="Name" error={e.name}>
          <Input
            value={f.name}
            maxLength={40}
            className="h-10"
            placeholder="e.g. General"
            data-testid="shift-name"
            onChange={(ev) => {
              const name = ev.target.value;
              // Suggest a tag from the name until one is typed.
              set({ name, ...(shift || f.shortName !== tagOf(f.name) ? {} : { shortName: tagOf(name) }) });
            }}
            required
          />
        </Field>
        <Field label="Tag" error={e.shortName} hint="On duty sheets">
          <Input value={f.shortName} maxLength={6} className="h-10" data-testid="shift-tag" onChange={(ev) => set({ shortName: ev.target.value })} required />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts" error={e.start}>
          <Input type="time" value={f.start} className="h-10" data-testid="shift-start" onChange={(ev) => set({ start: ev.target.value })} required />
        </Field>
        <Field label="Ends" error={e.end}>
          <Input type="time" value={f.end} className="h-10" data-testid="shift-end" onChange={(ev) => set({ end: ev.target.value })} required />
        </Field>
      </div>
      {length !== null && (
        <p className="-mt-2 text-xs text-muted-foreground" data-testid="shift-length">
          {shiftHours({ startMinute: start!, endMinute: end! })} · {formatDuration(length)}
          {end! <= start! ? " · ends the next day" : ""}
        </p>
      )}

      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Works as</legend>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Works as">
          {SHIFTS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={f.worksAs === t.id}
              data-testid={`shift-works-${t.id.toLowerCase()}`}
              onClick={() => set({ worksAs: t.id })}
              className={cn(
                "rounded-xl border p-2.5 text-left text-xs",
                f.worksAs === t.id ? "border-primary bg-primary/10 ring-1 ring-primary" : "hover:bg-muted",
              )}
            >
              <span className="block text-sm font-medium">{t.label}</span>
              <span className="text-muted-foreground">{t.note}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Colour</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
          {SHIFT_COLOR_IDS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={f.color === c}
              aria-label={SHIFT_COLORS[c].label}
              title={SHIFT_COLORS[c].label}
              onClick={() => set({ color: c })}
              className={cn("flex size-9 items-center justify-center rounded-full border", f.color === c && "ring-2 ring-primary ring-offset-2")}
            >
              <span className={cn("size-5 rounded-full", SHIFT_COLORS[c].dot)} />
            </button>
          ))}
        </div>
      </fieldset>

      <Field
        label="Cash declaration closes"
        error={e.cashCloseMinutes}
        hint={`Opens when the shift starts.${preview(start, end, cashMinutes)}`}
      >
        <NativeSelect value={f.cash} onChange={(ev) => set({ cash: ev.target.value })} className="[&>select]:h-10" data-testid="shift-cash-close">
          {choices(cashMinutes).map((m) => (
            <option key={m} value={String(m)}>
              {closeLabel(m)}
            </option>
          ))}
          <option value="">{CASH_NONE}</option>
        </NativeSelect>
      </Field>

      <Field
        label="Stock entry closes"
        error={e.stockCloseMinutes}
        hint={`Counts, receipts and rejections by staff on this shift.${preview(start, end, stockMinutes)}`}
      >
        <NativeSelect value={f.stock} onChange={(ev) => set({ stock: ev.target.value })} className="[&>select]:h-10" data-testid="shift-stock-close">
          <option value="">{STOCK_NONE}</option>
          {choices(stockMinutes).map((m) => (
            <option key={m} value={String(m)}>
              {closeLabel(m)}
            </option>
          ))}
        </NativeSelect>
      </Field>

      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={action.pending}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={action.pending} data-testid="shift-save">
          {action.pending && <Loader2 className="animate-spin" />} {shift ? "Save" : "Add shift"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** "M" from "Morning", "GEN" from "General", "LN" from "Late night". */
function tagOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length > 1) return words.map((w) => w[0]).join("").slice(0, 6).toUpperCase();
  return (words[0] ?? "").slice(0, 3).replace(/^./, (c) => c.toUpperCase());
}

/** " Closes at 8 PM." for the hint under a close choice. */
function preview(start: number | null, end: number | null, minutes: number | null): string {
  if (start === null || end === null || start === end || minutes === null) return "";
  const nextDay = end <= start || end + minutes >= 1440;
  return ` Closes at ${formatClock((end + minutes) % 1440)}${nextDay ? " (next day)" : ""}.`;
}
