"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Archive, ArchiveRestore, Ban, Copy, Pencil, Plus, Printer, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { cn } from "cn";
import {
  copyPreviousDayShows,
  deleteQrShow,
  type QrScreenInput,
  type QrShowInput,
  replaceQrScreenCode,
  saveQrScreen,
  saveQrShow,
  setQrScreenActive,
  setQrShowCancelled,
} from "@/actions/qr-setup";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DayNav } from "@/components/day-nav";
import { Field } from "@/components/field";
import { EditOnly } from "@/components/permit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useAction } from "@/hooks/use-action";
import type { QrScreen, QrShow } from "@/lib/data/qr";
import { formatDateLong } from "@/lib/dates";
import { formatSeatLayout } from "@/lib/qr/seats";
import { zonedClock } from "@/lib/qr/show-times";

type Option = { id: string; name: string };
const seatCount = (s: QrScreen) => s.seatRows.reduce((n, r) => n + r.seats, 0);

export function ScreensManager({
  screens,
  codes,
  shows,
  previousCount,
  sections,
  date,
  today,
}: {
  screens: QrScreen[];
  codes: Record<string, string>;
  shows: QrShow[];
  previousCount: number;
  sections: Option[];
  date: string;
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [editingScreen, setEditingScreen] = useState<QrScreen | "new" | null>(null);
  const [editingShow, setEditingShow] = useState<QrShow | { screenId: string } | null>(null);
  const copy = useAction(copyPreviousDayShows);
  const active = screens.filter((s) => s.isActive);
  const archived = screens.filter((s) => !s.isActive);
  const go = (d: string) => router.push(d === today ? pathname : `${pathname}?date=${d}`);

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Screens</h2>
          <EditOnly>
            <Button onClick={() => setEditingScreen("new")} data-testid="qr-screen-add">
              <Plus /> Add screen
            </Button>
          </EditOnly>
        </div>
        {screens.length === 0 && (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            Add each screen with its seat layout. Each gets its own QR code to print and place in the hall.
          </p>
        )}
        <ul className="grid gap-3 md:grid-cols-2">
          {[...active, ...archived].map((s) => (
            <ScreenCard key={s.id} screen={s} svg={codes[s.id] ?? ""} section={sections.find((x) => x.id === s.serveSectionId)?.name ?? null} onEdit={() => setEditingScreen(s)} />
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-lg font-semibold">Shows</h2>
          <DayNav date={date} today={today} go={go} tomorrow />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {formatDateLong(date)}: {shows.filter((s) => !s.isCancelled).length} shows. Type times as 24-hour time; a time before 6 AM is after midnight.
          </p>
          <EditOnly>
            <Button variant="outline" disabled={copy.pending || previousCount === 0 || active.length === 0} onClick={() => copy.run({ businessDate: date })} data-testid="qr-shows-copy">
              <Copy /> Copy previous day{previousCount ? ` (${previousCount})` : ""}
            </Button>
          </EditOnly>
        </div>
        {active.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add a screen to add its shows.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {active.map((s) => (
              <ScreenShows key={s.id} screen={s} shows={shows.filter((x) => x.screenId === s.id)} onAdd={() => setEditingShow({ screenId: s.id })} onEdit={setEditingShow} />
            ))}
          </div>
        )}
      </section>

      <Dialog open={editingScreen !== null} onOpenChange={(o) => !o && setEditingScreen(null)}>
        <DialogContent className="sm:max-w-md">
          {editingScreen !== null && <ScreenForm screen={editingScreen === "new" ? null : editingScreen} sections={sections} onClose={() => setEditingScreen(null)} />}
        </DialogContent>
      </Dialog>
      <Dialog open={editingShow !== null} onOpenChange={(o) => !o && setEditingShow(null)}>
        <DialogContent className="sm:max-w-md">
          {editingShow !== null && <ShowForm show={editingShow} screens={active} date={date} onClose={() => setEditingShow(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ScreenCard({ screen: s, svg, section, onEdit }: { screen: QrScreen; svg: string; section: string | null; onEdit: () => void }) {
  const archive = useAction(setQrScreenActive);
  const replace = useAction(replaceQrScreenCode);
  const [confirmReplace, setConfirmReplace] = useState(false);
  return (
    <li className={cn("flex gap-4 rounded-2xl border bg-card p-4", !s.isActive && "opacity-70")} data-testid={`qr-screen-${s.name}`}>
      <div
        className="size-24 shrink-0 overflow-hidden rounded-lg border bg-white p-1 [&_svg]:size-full"
        aria-label={`QR code for ${s.name}`}
        role="img"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {s.name}
          {!s.isActive && <Badge variant="secondary">Archived</Badge>}
        </p>
        <p className="text-sm text-muted-foreground">
          {seatCount(s)} seats · {formatSeatLayout(s.seatRows) || "no layout"}
        </p>
        <p className="text-xs text-muted-foreground">{section ? `Served from ${section}` : "No serving section yet"}</p>
        <div className="flex flex-wrap gap-1 pt-1">
          {s.isActive && (
            <Link href={`/admin/screens/${s.id}/print`} target="_blank" className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[0.8rem] hover:bg-muted" data-testid={`qr-screen-print-${s.name}`}>
              <Printer className="size-3.5" /> Print QR
            </Link>
          )}
          <EditOnly>
            {s.isActive && (
              <>
                <Button variant="ghost" size="sm" onClick={onEdit}>
                  <Pencil /> Edit
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmReplace(true)}>
                  <RefreshCw /> New code
                </Button>
              </>
            )}
            <Button variant="ghost" size="sm" disabled={archive.pending} onClick={() => archive.run({ id: s.id, active: !s.isActive })}>
              {s.isActive ? <Archive /> : <ArchiveRestore />} {s.isActive ? "Archive" : "Restore"}
            </Button>
          </EditOnly>
        </div>
      </div>
      <ConfirmDialog
        open={confirmReplace}
        onOpenChange={setConfirmReplace}
        title={`New QR code for ${s.name}?`}
        description="The code printed now stops working at once. Print the new one and replace it in the hall."
        confirmLabel="Replace code"
        destructive
        pending={replace.pending}
        onConfirm={async () => {
          if (await replace.run({ id: s.id })) setConfirmReplace(false);
        }}
      />
    </li>
  );
}

function ScreenShows({ screen, shows, onAdd, onEdit }: { screen: QrScreen; shows: QrShow[]; onAdd: () => void; onEdit: (s: QrShow) => void }) {
  return (
    <div className="rounded-2xl border bg-card p-4" data-testid={`qr-shows-${screen.name}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-medium">{screen.name}</h3>
        <EditOnly>
          <Button variant="ghost" size="sm" onClick={onAdd} data-testid={`qr-show-add-${screen.name}`}>
            <Plus /> Show
          </Button>
        </EditOnly>
      </div>
      {shows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No shows.</p>
      ) : (
        <ul className="divide-y">
          {shows.map((s) => (
            <ShowRow key={s.id} show={s} onEdit={() => onEdit(s)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ShowRow({ show: s, onEdit }: { show: QrShow; onEdit: () => void }) {
  const cancel = useAction(setQrShowCancelled);
  const remove = useAction(deleteQrShow);
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm", s.isCancelled && "text-muted-foreground line-through")}>
      <span className="w-28 font-medium tabular-nums">
        {zonedClock(s.startsAt)}–{zonedClock(s.endsAt)}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {s.title}
        <span className="text-xs text-muted-foreground">{s.intervalAt ? ` · interval ${zonedClock(s.intervalAt)}` : " · no interval"}</span>
      </span>
      {s.isCancelled && <Badge variant="secondary">Cancelled</Badge>}
      <EditOnly>
        <span className="flex gap-1">
          {!s.isCancelled && (
            <Button variant="ghost" size="icon-sm" aria-label={`Edit ${s.title}`} onClick={onEdit}>
              <Pencil />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={s.isCancelled ? `Put ${s.title} back on` : `Cancel ${s.title}`}
            disabled={cancel.pending}
            onClick={() => cancel.run({ id: s.id, cancelled: !s.isCancelled })}
          >
            {s.isCancelled ? <RotateCcw /> : <Ban />}
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Delete ${s.title}`} onClick={() => setConfirmDelete(true)}>
            <Trash2 />
          </Button>
        </span>
      </EditOnly>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${s.title} at ${zonedClock(s.startsAt)}?`}
        description="For a show typed by mistake. To stop orders for a real show, cancel it instead."
        confirmLabel="Delete"
        destructive
        pending={remove.pending}
        onConfirm={async () => {
          if (await remove.run({ id: s.id })) setConfirmDelete(false);
        }}
      />
    </li>
  );
}

function ScreenForm({ screen, sections, onClose }: { screen: QrScreen | null; sections: Option[]; onClose: () => void }) {
  const [form, setForm] = useState<QrScreenInput>({
    id: screen?.id,
    name: screen?.name ?? "",
    seats: screen ? formatSeatLayout(screen.seatRows) : "",
    serveSectionId: screen?.serveSectionId ?? null,
  });
  const action = useAction(saveQrScreen);
  const e = action.fieldErrors;
  return (
    <form
      className="grid gap-4"
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (await action.run(form)) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>{screen ? `Edit ${screen.name}` : "Add screen"}</DialogTitle>
        <DialogDescription>Guests pick their seat from this layout.</DialogDescription>
      </DialogHeader>
      <Field label="Name" error={e.name}>
        <Input value={form.name} maxLength={40} onChange={(ev) => setForm({ ...form, name: ev.target.value })} placeholder="Screen 1" data-testid="qr-screen-name" />
      </Field>
      <Field label="Seat rows" hint="One letter per row and its seat count, like A-J:20, K:16" error={e.seats}>
        <Input value={form.seats} onChange={(ev) => setForm({ ...form, seats: ev.target.value })} placeholder="A-J:20, K:16" data-testid="qr-screen-seats" />
      </Field>
      <Field label="Served from" hint="The section whose staff take orders to this screen" error={e.serveSectionId}>
        <NativeSelect value={form.serveSectionId ?? ""} onChange={(ev) => setForm({ ...form, serveSectionId: ev.target.value || null })}>
          <option value="">Not set</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={action.pending} data-testid="qr-screen-save">
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

function ShowForm({ show, screens, date, onClose }: { show: QrShow | { screenId: string }; screens: QrScreen[]; date: string; onClose: () => void }) {
  const existing = "id" in show ? show : null;
  const [form, setForm] = useState<QrShowInput>({
    id: existing?.id,
    screenId: show.screenId,
    businessDate: existing?.businessDate ?? date,
    title: existing?.title ?? "",
    start: existing ? zonedClock(existing.startsAt) : "",
    interval: existing?.intervalAt ? zonedClock(existing.intervalAt) : "",
    end: existing ? zonedClock(existing.endsAt) : "",
  });
  const action = useAction(saveQrShow);
  const e = action.fieldErrors;
  return (
    <form
      className="grid gap-4"
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (await action.run(form)) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>{existing ? `Edit ${existing.title}` : "Add show"}</DialogTitle>
        <DialogDescription>{formatDateLong(form.businessDate)}. A time before 6 AM counts as after midnight.</DialogDescription>
      </DialogHeader>
      <Field label="Screen" error={e.screenId}>
        <NativeSelect value={form.screenId} onChange={(ev) => setForm({ ...form, screenId: ev.target.value })}>
          {screens.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Film" error={e.title}>
        <Input value={form.title} maxLength={80} onChange={(ev) => setForm({ ...form, title: ev.target.value })} data-testid="qr-show-title" />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Starts" error={e.start}>
          <Input value={form.start} type="time" onChange={(ev) => setForm({ ...form, start: ev.target.value })} data-testid="qr-show-start" />
        </Field>
        <Field label="Interval" hint="Optional">
          <Input value={form.interval} type="time" onChange={(ev) => setForm({ ...form, interval: ev.target.value })} data-testid="qr-show-interval" />
        </Field>
        <Field label="Ends" error={e.end}>
          <Input value={form.end} type="time" onChange={(ev) => setForm({ ...form, end: ev.target.value })} data-testid="qr-show-end" />
        </Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={action.pending} data-testid="qr-show-save">
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
