"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BellRing, Check, ChevronDown, Loader2, Lock, LockKeyhole, PencilLine, Send, ShieldCheck, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { cancelCashRequest, reopenCash, requestCashEdit, requestCashLock, requestCashLockAll, saveVistaFigures } from "@/actions/cash";
import { AutoRefresh } from "@/components/auto-refresh";
import { Breakdown, CashStatusBadge, OutcomeBadge, ResultTable } from "@/components/cash";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DeclarationEditor } from "@/components/declaration-editor";
import { applyKey, DOCKED_KEYPAD_SPACE, DockedKeypad, type KeypadKey, revealAboveKeypad, useCoarsePointer } from "@/components/keypad";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft, useHasDraft, useHasDraftWithPrefix } from "@/lib/drafts";
import {
  amountText,
  type DeclarationInput,
  declarationText,
  editRequestMessage,
  formatRupees,
  parseDeclaration,
  parseOptionalAmount,
  reconcile,
  summarize,
} from "@/lib/cash";
import type { AdminCashRow } from "@/lib/data/cash";
import { addDays, formatDateTime, formatTime, getBusinessDate } from "@/lib/dates";
import { colorOf, formatClock, shiftHours } from "@/lib/shifts";

type Field = "cash" | "card";
type VistaText = Record<Field, string>;
type SaveState = "saving" | "saved" | "error" | "invalid";

const serverText = (row: AdminCashRow): VistaText => ({
  cash: amountText(row.recon?.expectedCash ?? null),
  card: amountText(row.recon?.expectedCard ?? null),
});
const sameText = (a: string, b: string) => {
  const pa = parseOptionalAmount(a);
  const pb = parseOptionalAmount(b);
  return pa.ok && pb.ok ? pa.value === pb.value : a === b;
};

const COLS = "lg:grid-cols-[minmax(10rem,1.5fr)_repeat(4,minmax(6.5rem,1fr))_repeat(3,minmax(6rem,1fr))_6.5rem]";

const subscribeNoop = () => () => {};
/** Vista figures typed on this device and not saved yet, by staff member. */
const vistaDraftKey = (date: string) => `vista:${date}`;
const fixDraftKey = (declarationId: string) => `cash-fix:${declarationId}`;

/** `approval`: Settings → staff OK before locking (on: Lock sends a request; off: Lock locks now and tells the staff member). */
export function CashBoard(props: { date: string; rows: AdminCashRow[]; approval: boolean }) {
  // Rendered again after hydration, with this device's unsaved Vista figures.
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  return <CashBoardInner key={hydrated ? "client" : "server"} restore={hydrated} {...props} />;
}

function CashBoardInner({ date, rows, restore, approval }: { date: string; rows: AdminCashRow[]; restore: boolean; approval: boolean }) {
  const router = useRouter();
  const coarse = useCoarsePointer();

  // Vista figures as typed. Adopts the server's values for rows not being edited here.
  const [restored] = useState(() => (restore ? loadDraft<Record<string, VistaText>>(vistaDraftKey(date)) : null) ?? {});
  const [vista, setVista] = useState<Record<string, VistaText>>(() =>
    Object.fromEntries(rows.map((r) => [r.userId, vistaEditable(r) && restored[r.userId] ? restored[r.userId] : serverText(r)])),
  );
  const [base, setBase] = useState(rows);
  if (rows !== base) {
    setVista((mine) =>
      Object.fromEntries(
        rows.map((r) => {
          const before = base.find((b) => b.userId === r.userId);
          const local = mine[r.userId];
          const untouched = !local || !before || (sameText(local.cash, serverText(before).cash) && sameText(local.card, serverText(before).card));
          return [r.userId, untouched ? serverText(r) : local];
        }),
      ),
    );
    setBase(rows);
  }
  const vistaRef = useRef(vista);
  useEffect(() => {
    vistaRef.current = vista;
  }, [vista]);

  const [initialSaveState] = useState<Record<string, SaveState>>(() =>
    Object.fromEntries(
      rows
        .filter((r) => vistaEditable(r) && restored[r.userId])
        .filter((r) => !sameText(restored[r.userId].cash, serverText(r).cash) || !sameText(restored[r.userId].card, serverText(r).card))
        .map((r) => [r.userId, "saving" as const]),
    ),
  );
  const [saveState, setSaveState] = useState<Record<string, SaveState>>(initialSaveState);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [active, setActive] = useState<{ userId: string; field: Field } | null>(null);

  const flush = useCallback(
    async (userId: string) => {
      const v = vistaRef.current[userId];
      if (!v) return;
      if (!parseOptionalAmount(v.cash).ok || !parseOptionalAmount(v.card).ok) {
        setSaveState((s) => ({ ...s, [userId]: "invalid" }));
        return;
      }
      setSaveState((s) => ({ ...s, [userId]: "saving" }));
      try {
        const res = await saveVistaFigures({ userId, businessDate: date, cash: v.cash, card: v.card });
        if (res.ok) setSaveState((s) => ({ ...s, [userId]: "saved" }));
        else {
          setSaveState((s) => ({ ...s, [userId]: "error" }));
          toast.error(res.error);
        }
      } catch {
        setSaveState((s) => ({ ...s, [userId]: "error" }));
        toast.error("Could not reach the server. The Vista figures are not saved.");
      }
    },
    [date],
  );

  function changeVista(userId: string, field: Field, text: string) {
    setVista((v) => ({ ...v, [userId]: { ...(v[userId] ?? { cash: "", card: "" }), [field]: text } }));
    setSaveState((s) => ({ ...s, [userId]: "saving" }));
    clearTimeout(timers.current.get(userId));
    timers.current.set(
      userId,
      setTimeout(() => void flush(userId), 700),
    );
  }
  useEffect(() => {
    const t = timers.current;
    return () => t.forEach((x) => clearTimeout(x));
  }, []);

  // Figures not saved to the server yet stay on this device (reload, Back, closed browser).
  useEffect(() => {
    if (!restore) return;
    const unsaved = Object.fromEntries(
      rows
        .filter((r) => vistaEditable(r) && vista[r.userId])
        .filter((r) => !sameText(vista[r.userId].cash, serverText(r).cash) || !sameText(vista[r.userId].card, serverText(r).card))
        .map((r) => [r.userId, vista[r.userId]]),
    );
    if (Object.keys(unsaved).length) saveDraft(vistaDraftKey(date), unsaved);
    else clearDraft(vistaDraftKey(date));
  }, [restore, rows, vista, date]);

  // Save the figures restored from a previous visit (as if just typed).
  useEffect(() => {
    for (const userId of Object.keys(initialSaveState)) timers.current.set(userId, setTimeout(() => void flush(userId), 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for what was restored on load
  }, []);

  // Phones: one keypad for the Vista fields (the correction editor has its own).
  const fields = rows.filter((r) => vistaEditable(r)).flatMap((r) => (["cash", "card"] as const).map((field) => ({ userId: r.userId, field })));
  const activeIndex = active ? fields.findIndex((f) => f.userId === active.userId && f.field === active.field) : -1;
  const docked = coarse && active !== null && activeIndex >= 0;
  const inputId = (userId: string, field: Field) => `vista-${field}-${userId}`;
  useEffect(() => {
    if (docked && active) revealAboveKeypad(document.getElementById(inputId(active.userId, active.field))?.closest("[data-person]"), 130);
  }, [docked, active]);
  const onKey = (key: KeypadKey) => {
    if (!active) return;
    changeVista(active.userId, active.field, applyKey(vista[active.userId]?.[active.field] ?? "", key, 2));
  };
  const focusField = (i: number) => document.getElementById(inputId(fields[i].userId, fields[i].field))?.focus({ preventScroll: true });

  const fixing = useHasDraftWithPrefix("cash-fix:");
  const busy = Object.values(saveState).includes("saving") || editing !== null || fixing || active !== null;

  // Day summary from saved figures.
  const declared = rows.filter((r) => r.declaration);
  const totalCash = declared.reduce((s, r) => s + r.declaration!.cash, 0);
  const totalCard = declared.reduce((s, r) => s + r.declaration!.card, 0);
  const withVista = rows.filter((r) => r.recon?.expectedCash != null && r.recon.expectedCard != null);
  const vistaCash = withVista.reduce((s, r) => s + r.recon!.expectedCash!, 0);
  const vistaCard = withVista.reduce((s, r) => s + r.recon!.expectedCard!, 0);
  const compared = rows.filter((r) => r.declaration && r.recon?.expectedCash != null && r.recon.expectedCard != null);
  const net = compared.reduce((s, r) => s + reconcile(r.declaration!, { cash: r.recon!.expectedCash!, card: r.recon!.expectedCard! }).overall, 0);
  const missing = rows.filter((r) => !r.declaration);
  const locked = rows.filter((r) => r.declaration?.status === "LOCKED").length;
  // With staff OK off, a lock request sent earlier (still waiting) can be locked now too.
  const ready = rows.filter(
    (r) =>
      (r.declaration?.status === "SUBMITTED" || (!approval && r.declaration?.status === "LOCK_PENDING")) &&
      !r.changePending &&
      r.recon?.expectedCash != null &&
      r.recon.expectedCard != null &&
      sameText(vista[r.userId]?.cash ?? "", serverText(r).cash) &&
      sameText(vista[r.userId]?.card ?? "", serverText(r).card),
  );

  return (
    <div className={cn("space-y-4", docked && DOCKED_KEYPAD_SPACE)}>
      <AutoRefresh seconds={20} paused={busy} />

      <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="cash-day-summary">
        <Stat label="Declared" value={formatRupees(totalCash + totalCard)} hint={`Cash ${formatRupees(totalCash)} · Card ${formatRupees(totalCard)}`} />
        <Stat label="Vista" value={formatRupees(vistaCash + vistaCard)} hint={`Cash ${formatRupees(vistaCash)} · Card ${formatRupees(vistaCard)}`} />
        <div>
          <p className="text-xs text-muted-foreground">Net result ({compared.length} compared)</p>
          <div className="mt-1">{compared.length ? <OutcomeBadge diff={net} className="h-7 text-sm" /> : <span className="text-muted-foreground">—</span>}</div>
        </div>
        <Stat
          label="Status"
          value={`${declared.length} of ${rows.length} submitted`}
          hint={`${locked} locked${missing.length ? ` · ${missing.length} not submitted` : ""}`}
        />
      </section>

      {missing.length > 0 && (
        <p className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive" data-testid="cash-missing">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          Not submitted yet: {missing.map((r) => r.fullName).join(", ")}
        </p>
      )}

      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground" data-testid="cash-lock-mode">
        {approval ? <ShieldCheck className="size-4 shrink-0" /> : <BellRing className="size-4 shrink-0" />}
        {approval ? "Staff confirmation required before locking" : "Direct lock"}
        <Link href="/admin/settings" className="text-primary hover:underline">
          Settings
        </Link>
      </p>

      {ready.length > 0 && <LockAll date={date} ready={ready} approval={approval} onDone={() => router.refresh()} />}

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">
          No one on duty
        </p>
      ) : (
        // No overflow-hidden here: it would stop the correction's totals bar from sticking.
        <div className="rounded-2xl border bg-card">
          <div className={cn("hidden gap-3 rounded-t-2xl border-b bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground lg:grid", COLS)}>
            <span>Staff</span>
            <span className="text-right">Declared cash</span>
            <span className="text-right">Declared card</span>
            <span>Vista cash</span>
            <span>Vista card</span>
            <span className="text-right">Cash diff</span>
            <span className="text-right">Card diff</span>
            <span className="text-right">Overall</span>
            <span />
          </div>
          <ul className="divide-y">
            {rows.map((r) => (
              <Person
                key={r.userId}
                row={r}
                date={date}
                vista={vista[r.userId] ?? { cash: "", card: "" }}
                saveState={saveState[r.userId]}
                ready={restore}
                coarse={coarse}
                inputId={inputId}
                active={active}
                open={open === r.userId}
                editing={editing === r.userId}
                approval={approval}
                onToggle={() => setOpen((o) => (o === r.userId ? null : r.userId))}
                onEditing={(on) => setEditing(on ? r.userId : null)}
                onFocusField={(field) => setActive({ userId: r.userId, field })}
                onBlurField={() => setActive(null)}
                onChange={(field, text) => changeVista(r.userId, field, text)}
              />
            ))}
          </ul>
        </div>
      )}

      {docked && active && (
        <DockedKeypad
          title={`${rows.find((r) => r.userId === active.userId)?.fullName} · Vista ${active.field}`}
          value={vista[active.userId]?.[active.field] ?? ""}
          onKey={onKey}
          canPrev={activeIndex > 0}
          canNext={activeIndex < fields.length - 1}
          onPrev={() => focusField(activeIndex - 1)}
          onNext={() => focusField(activeIndex + 1)}
          onDone={() => {
            (document.activeElement as HTMLElement | null)?.blur();
            setActive(null);
          }}
        />
      )}
    </div>
  );
}

/** Vista figures can be typed until a request is sent (and never once locked). */
const vistaEditable = (r: AdminCashRow) => (!r.declaration && !r.weekOff) || r.declaration?.status === "SUBMITTED";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-muted-foreground tabular-nums">{hint}</p>}
    </div>
  );
}

function Person({
  row,
  date,
  vista,
  saveState,
  ready,
  coarse,
  inputId,
  active,
  open,
  editing,
  approval,
  onToggle,
  onEditing,
  onFocusField,
  onBlurField,
  onChange,
}: {
  row: AdminCashRow;
  date: string;
  vista: VistaText;
  saveState?: SaveState;
  /** False until this device's unsaved figures are loaded. */
  ready: boolean;
  coarse: boolean;
  inputId: (userId: string, field: Field) => string;
  active: { userId: string; field: Field } | null;
  open: boolean;
  editing: boolean;
  approval: boolean;
  onToggle: () => void;
  onEditing: (on: boolean) => void;
  onFocusField: (field: Field) => void;
  onBlurField: () => void;
  onChange: (field: Field, text: string) => void;
}) {
  const d = row.declaration;
  // An unsaved correction reopens after a reload, Back or a closed browser.
  const hasFix = useHasDraft(d?.status === "SUBMITTED" ? fixDraftKey(d.id) : null, d ? String(d.version) : null);
  const cash = parseOptionalAmount(vista.cash);
  const card = parseOptionalAmount(vista.card);
  const vCash = cash.ok ? cash.value : null;
  const vCard = card.ok ? card.value : null;
  const both = vCash !== null && vCard !== null;
  const result = d && both ? reconcile(d, { cash: vCash, card: vCard }) : null;
  const editable = vistaEditable(row);
  const slug = row.username;

  const vistaInput = (field: Field) => {
    const p = field === "cash" ? cash : card;
    return (
      <div className="space-y-0.5">
        <span className="text-xs text-muted-foreground lg:hidden">Vista {field}</span>
        <Input
          id={inputId(row.userId, field)}
          value={vista[field]}
          inputMode={coarse ? "none" : "decimal"}
          autoComplete="off"
          placeholder="—"
          disabled={!editable || !ready}
          aria-label={`Vista ${field} for ${row.fullName}`}
          aria-invalid={p.ok ? undefined : true}
          data-testid={`vista-${field}-${slug}`}
          className={cn(
            "h-10 text-right tabular-nums",
            active?.userId === row.userId && active.field === field && coarse && "ring-2 ring-primary",
          )}
          onFocus={() => onFocusField(field)}
          onBlur={onBlurField}
          onChange={(e) => onChange(field, e.target.value.replace(/[^0-9.+\-− ]/g, ""))}
        />
        {!p.ok && <p className="text-xs text-destructive">{p.error}</p>}
      </div>
    );
  };

  return (
    <li data-person data-testid={`cash-row-${slug}`} className={cn(!d && "bg-destructive/5")}>
      <div className={cn("grid grid-cols-2 items-center gap-x-3 gap-y-2 px-4 py-3", COLS)}>
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <p className="truncate font-medium">{row.fullName}</p>
          <p className="text-xs text-muted-foreground">
            {row.username}
            {row.weekOff ? " · Week off" : !row.shift && " · not on the roster"}
          </p>
          {row.shift && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground" title={shiftHours(row.shift)}>
              <span className={cn("size-2 shrink-0 rounded-full", colorOf(row.shift.color).dot)} aria-hidden />
              {row.shift.name} · {shiftHours(row.shift)}
            </p>
          )}
          <CashStatusBadge status={d?.status ?? null} className="mt-1" />
        </div>
        <Amount label="Declared cash" value={d?.cash ?? null} testId={`declared-cash-${slug}`} />
        <Amount label="Declared card" value={d?.card ?? null} testId={`declared-card-${slug}`} />
        {vistaInput("cash")}
        {vistaInput("card")}
        <Diff label="Cash diff" diff={result?.cashDiff ?? null} testId={`diff-cash-${slug}`} />
        <Diff label="Card diff" diff={result?.cardDiff ?? null} testId={`diff-card-${slug}`} />
        <Diff label="Overall" diff={result?.overall ?? null} testId={`diff-overall-${slug}`} />
        <div className="col-span-2 flex items-center justify-between gap-2 lg:col-span-1 lg:flex-col lg:items-end">
          <SaveBadge state={saveState} />
          {d && (
            <Button variant="outline" size="sm" onClick={onToggle} aria-expanded={open} data-testid={`details-${slug}`}>
              Details <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
            </Button>
          )}
        </div>
        <p className="col-span-full text-sm" data-testid={`summary-${slug}`}>
          {!d ? (
            <NotSubmitted row={row} date={date} />
          ) : result ? (
            <span className={cn(result.overallOutcome === "short" ? "text-destructive" : result.overallOutcome === "excess" ? "text-warning" : "text-success", "font-medium")}>
              {result.summary}
            </span>
          ) : (
            <span className="text-muted-foreground">Awaiting Vista figures</span>
          )}
        </p>
      </div>
      {(open || hasFix) && d && (
        <Details
          row={row}
          date={date}
          vistaCash={vCash}
          vistaCard={vCard}
          vistaSaved={saveState !== "saving" && saveState !== "invalid"}
          editing={editing || hasFix}
          approval={approval}
          onEditing={(on) => {
            if (!on) clearDraft(fixDraftKey(d.id));
            onEditing(on);
          }}
        />
      )}
    </li>
  );
}

/** Not declared yet: when the person can still declare, and a way to reopen a closed window. */
function NotSubmitted({ row, date }: { row: AdminCashRow; date: string }) {
  const { run, pending } = useAction(reopenCash);
  const [choosing, setChoosing] = useState(false);
  const w = row.window;
  const today = getBusinessDate();
  const canReopen = date <= today && date >= addDays(today, -1) && !row.weekOff;
  const when =
    w.state === "NOT_YET" && w.opensAt
      ? `Opens at ${formatClock(row.shift!.startMinute)}.`
      : w.state === "OPEN"
        ? `${w.reopenedUntil ? "Reopened: can" : "Can"} declare until ${formatTime(w.closesAt)}.`
        : w.state === "CLOSED"
          ? `Closed at ${formatTime(w.closesAt)}.`
          : "";
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-medium text-destructive">Not submitted yet.</span>
      {when && (
        <span className="text-muted-foreground" data-testid={`cash-window-${row.username}`}>
          {when}
        </span>
      )}
      {canReopen && (w.state === "CLOSED" || w.reopenedUntil) &&
        (choosing ? (
          <span className="flex flex-wrap items-center gap-1" role="group" aria-label={`Reopen for ${row.fullName}`}>
            <span className="text-xs text-muted-foreground">Let them declare for</span>
            {[30, 60, 120, 240].map((m) => (
              <Button
                key={m}
                size="sm"
                variant="outline"
                disabled={pending}
                data-testid={`reopen-${m}-${row.username}`}
                onClick={async () => {
                  if (await run({ userId: row.userId, businessDate: date, minutes: m })) setChoosing(false);
                }}
              >
                {m < 60 ? `${m} min` : `${m / 60} h`}
              </Button>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setChoosing(false)} aria-label="Cancel">
              <X />
            </Button>
          </span>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setChoosing(true)} data-testid={`reopen-${row.username}`}>
            <Undo2 /> {w.reopenedUntil ? "Extend" : "Reopen"}
          </Button>
        ))}
    </span>
  );
}

function Amount({ label, value, testId }: { label: string; value: number | null; testId: string }) {
  return (
    <div className="lg:text-right">
      <span className="block text-xs text-muted-foreground lg:hidden">{label}</span>
      <span className="font-medium tabular-nums" data-testid={testId}>
        {value === null ? "—" : formatRupees(value)}
      </span>
    </div>
  );
}

function Diff({ label, diff, testId }: { label: string; diff: number | null; testId: string }) {
  return (
    <div className="lg:text-right" data-testid={testId}>
      <span className="block text-xs text-muted-foreground lg:hidden">{label}</span>
      {diff === null ? <span className="text-muted-foreground">—</span> : <OutcomeBadge diff={diff} />}
    </div>
  );
}

function SaveBadge({ state }: { state?: SaveState }) {
  if (!state) return <span />;
  const map = {
    saving: { icon: <Loader2 className="size-3.5 animate-spin" />, text: "Saving…", cls: "text-muted-foreground" },
    saved: { icon: <Check className="size-3.5" />, text: "Saved", cls: "text-success" },
    error: { icon: <X className="size-3.5" />, text: "Not saved", cls: "text-destructive" },
    invalid: { icon: <X className="size-3.5" />, text: "Check amount", cls: "text-destructive" },
  }[state];
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", map.cls)} aria-live="polite" data-testid="vista-save-state">
      {map.icon}
      {map.text}
    </span>
  );
}

/** One person: their notes and card (read-only), any pending request, correction and lock. */
function Details({
  row,
  date,
  vistaCash,
  vistaCard,
  vistaSaved,
  editing,
  approval,
  onEditing,
}: {
  row: AdminCashRow;
  date: string;
  vistaCash: number | null;
  vistaCard: number | null;
  vistaSaved: boolean;
  editing: boolean;
  approval: boolean;
  onEditing: (on: boolean) => void;
}) {
  const router = useRouter();
  const d = row.declaration!;
  const savedVista = row.recon?.expectedCash != null && row.recon.expectedCard != null;
  const [confirmLock, setConfirmLock] = useState(false);
  const lock = useAction(requestCashLock);
  const cancel = useAction(cancelCashRequest);
  const slug = row.username;

  async function sendLock() {
    const ok = await lock.run({
      declarationId: d.id,
      version: d.version,
      approval,
      vistaCash: row.recon?.expectedCash ?? undefined,
      vistaCard: row.recon?.expectedCard ?? undefined,
    });
    setConfirmLock(false);
    router.refresh();
    return ok;
  }

  return (
    <div className="space-y-4 border-t bg-muted/30 px-4 py-4" data-testid={`cash-details-${slug}`}>
      {d.status === "LOCKED" ? (
        <div className="space-y-1 text-sm">
          <p className="flex items-center gap-2 font-medium text-success">
            <LockKeyhole className="size-4" /> Locked{row.recon?.lockedAt ? ` · ${formatDateTime(row.recon.lockedAt)}` : ""}. Nobody can change it.
          </p>
          {d.notice && (
            <p className="flex items-center gap-2 text-muted-foreground" data-testid={`lock-notice-${slug}`}>
              <BellRing className="size-4 shrink-0" />
              Locked without {row.fullName}&apos;s OK.{" "}
              {d.notice.seenAt ? `They saw it ${formatDateTime(d.notice.seenAt)}.` : "They have not seen it yet."}
            </p>
          )}
        </div>
      ) : d.pending ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
          <span className="flex items-center gap-2 font-medium text-warning">
            <Send className="size-4" />
            {d.pending.kind === "EDIT"
              ? `Awaiting ${row.fullName}'s approval`
              : `Awaiting ${row.fullName}'s confirmation`}
          </span>
          <span className="flex flex-wrap gap-2">
            {!approval && d.pending.kind === "LOCK" && savedVista && (
              <Button size="sm" onClick={() => setConfirmLock(true)} data-testid={`lock-now-${slug}`}>
                <Lock /> Lock now
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={cancel.pending}
              data-testid={`cancel-request-${slug}`}
              onClick={async () => {
                if (await cancel.run({ requestId: d.pending!.id })) router.refresh();
              }}
            >
              {cancel.pending ? <Loader2 className="animate-spin" /> : <Undo2 />} Withdraw request
            </Button>
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-3">
          <h3 className="mb-1 text-sm font-medium">
            {d.pending?.kind === "EDIT" && d.pending.changes ? "Correction sent (submitted → corrected)" : `Declared by ${row.fullName}`}
          </h3>
          {d.pending?.kind === "EDIT" && d.pending.changes ? (
            <Breakdown
              counts={d.pending.changes.after.counts}
              card={d.pending.changes.after.card}
              compare={d.pending.changes.before}
              change={d.change}
              changeTo={row.changeTo ?? undefined}
            />
          ) : (
            <Breakdown counts={d.counts} card={d.card} change={d.change} changeTo={row.changeTo ?? undefined} />
          )}
        </div>
        <div className="rounded-xl border bg-card p-3">
          <h3 className="mb-1 text-sm font-medium">Result</h3>
          {d.pending ? (
            <ResultTable cash={d.pending.cash} card={d.pending.card} vistaCash={d.pending.expectedCash} vistaCard={d.pending.expectedCard} />
          ) : d.status === "LOCKED" && row.recon?.expectedCash != null && row.recon.expectedCard != null ? (
            <ResultTable cash={d.cash} card={d.card} vistaCash={row.recon.expectedCash} vistaCard={row.recon.expectedCard} testId={`locked-result-${slug}`} />
          ) : vistaCash !== null && vistaCard !== null ? (
            <ResultTable cash={d.cash} card={d.card} vistaCash={vistaCash} vistaCard={vistaCard} />
          ) : (
            <p className="text-sm text-muted-foreground">Awaiting Vista figures</p>
          )}
        </div>
      </div>

      {d.status === "SUBMITTED" &&
        (editing ? (
          <Correction row={row} vistaCash={row.recon?.expectedCash ?? null} vistaCard={row.recon?.expectedCard ?? null} onClose={() => onEditing(false)} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="lg" onClick={() => onEditing(true)} data-testid={`correct-${slug}`}>
              <PencilLine /> Correct figures
            </Button>
            <Button
              size="lg"
              disabled={!savedVista || !vistaSaved}
              onClick={() => setConfirmLock(true)}
              data-testid={`lock-${slug}`}
              title={savedVista ? undefined : "Vista figures required"}
            >
              <Lock /> Lock
            </Button>
          </div>
        ))}

      {savedVista && (
        <ConfirmDialog
          open={confirmLock}
          onOpenChange={setConfirmLock}
          title={`Lock ${row.fullName}'s cash for ${date.split("-").reverse().join("-")}?`}
          description={
            approval
              ? `Locks when ${row.fullName} confirms. This cannot be undone.`
              : "This cannot be undone."
          }
          confirmLabel={approval ? "Send lock request" : "Lock now"}
          pending={lock.pending}
          onConfirm={sendLock}
        >
          <div data-testid={`lock-confirm-${slug}`}>
            <ResultTable cash={d.cash} card={d.card} vistaCash={row.recon!.expectedCash!} vistaCard={row.recon!.expectedCard!} />
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** The admin corrects the figures; the staff member is asked to approve them (with the resulting shortage). */
function Correction({
  row,
  vistaCash,
  vistaCard,
  onClose,
}: {
  row: AdminCashRow;
  vistaCash: number | null;
  vistaCard: number | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const d = row.declaration!;
  const draftKey = fixDraftKey(d.id);
  const [value, setValue] = useState<DeclarationInput>(() => loadDraft<DeclarationInput>(draftKey, String(d.version)) ?? declarationText(d));
  const [version] = useState(d.version);
  const [keypad, setKeypad] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const action = useAction(requestCashEdit);
  const onKeypadChange = useCallback((o: boolean) => setKeypad(o), []);
  const typed = parseDeclaration(value);
  // The change cash handed over is part of the cash; the correction edits notes, coins and card only.
  const parsed = typed.ok ? { ok: true as const, figures: { ...typed.figures, cash: typed.figures.cash + d.change, change: d.change } } : typed;
  const changed =
    parsed.ok && (parsed.figures.card !== d.card || Object.entries(parsed.figures.counts).some(([k, n]) => (d.counts[Number(k)] ?? 0) !== n));
  const both = vistaCash !== null && vistaCard !== null;
  const result = parsed.ok && both ? reconcile(parsed.figures, { cash: vistaCash, card: vistaCard }) : null;
  const stale = d.version !== version;
  const [initialText] = useState(() => JSON.stringify(declarationText(d)));

  // Keep the correction on this device until it is sent or cancelled.
  useEffect(() => {
    if (JSON.stringify(value) === initialText) clearDraft(draftKey);
    else saveDraft(draftKey, value, String(version));
  }, [draftKey, value, version, initialText]);

  async function send() {
    const ok = await action.run({ declarationId: d.id, version, figures: value });
    setConfirm(false);
    if (ok) {
      clearDraft(draftKey);
      onClose();
    }
    router.refresh();
  }

  return (
    <div className={cn("space-y-3 rounded-xl border-2 border-primary/30 bg-card p-3", keypad && DOCKED_KEYPAD_SPACE)} data-testid={`correction-${row.username}`}>
      <h3 className="font-medium">Correct {row.fullName}&apos;s figures</h3>
      {stale && (
        <p className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">
          {row.fullName}&apos;s record changed since you started. Close and reopen the correction.
        </p>
      )}
      {d.change > 0 && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-testid="correction-change">
          Excludes {formatRupees(d.change)} change cash handed to {row.changeTo ?? "the evening shift"}.
        </p>
      )}
      <DeclarationEditor
        value={value}
        onChange={setValue}
        errors={action.fieldErrors}
        disabled={action.pending}
        stickyClass="top-[6.5rem] lg:top-0"
        revealTop={190}
        onKeypadChange={onKeypadChange}
        idPrefix={`fix-${row.username}`}
      />
      {result && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="correction-preview">
          {row.fullName} will be asked: “{editRequestMessage(result.overall)}”
          <br />
          <span className="text-muted-foreground">{summarize(result.cashDiff, result.cardDiff)}</span>
        </p>
      )}
      {!both && <p className="text-sm text-destructive">Enter and save both Vista figures first: the staff member is shown the resulting shortage.</p>}
      {!keypad && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="lg" onClick={onClose} disabled={action.pending}>
            <X /> Cancel
          </Button>
          <Button size="lg" disabled={!changed || !both || stale || action.pending} onClick={() => setConfirm(true)} data-testid="correction-send">
            <Send /> Send for approval
          </Button>
        </div>
      )}
      {parsed.ok && result && (
        <ConfirmDialog
          open={confirm}
          onOpenChange={setConfirm}
          title={`Send the correction to ${row.fullName}?`}
          description="Applied once they approve."
          confirmLabel="Send for approval"
          pending={action.pending}
          onConfirm={send}
        >
          <div className="max-h-[50dvh] space-y-3 overflow-y-auto">
            <Breakdown
              counts={parsed.figures.counts}
              card={parsed.figures.card}
              compare={{ counts: d.counts, card: d.card }}
              change={d.change}
              changeTo={row.changeTo ?? undefined}
            />
            <ResultTable cash={parsed.figures.cash} card={parsed.figures.card} vistaCash={vistaCash!} vistaCard={vistaCard!} />
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** "Lock all ready": everyone submitted with saved Vista figures, as lock requests (staff OK on) or locked now (off). */
function LockAll({ date, ready, approval, onDone }: { date: string; ready: AdminCashRow[]; approval: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const action = useAction(requestCashLockAll);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
        <p className="text-sm">
          <span className="font-medium">{ready.length}</span> ready to lock ({approval ? "submitted" : "submitted or waiting for OK"}, Vista figures saved).
        </p>
        <Button onClick={() => setOpen(true)} data-testid="lock-all">
          <Lock /> Lock all ready
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={approval ? `Send lock requests for ${date.split("-").reverse().join("-")}?` : `Lock everyone ready for ${date.split("-").reverse().join("-")}?`}
        description={
          approval
            ? "Each record locks when its owner confirms. This cannot be undone."
            : "This cannot be undone."
        }
        confirmLabel={approval ? `Send ${ready.length} lock request${ready.length === 1 ? "" : "s"}` : `Lock ${ready.length} now`}
        pending={action.pending}
        onConfirm={async () => {
          await action.run({
            approval,
            items: ready.map((r) => ({
              declarationId: r.declaration!.id,
              version: r.declaration!.version,
              vistaCash: r.recon!.expectedCash!,
              vistaCard: r.recon!.expectedCard!,
            })),
          });
          setOpen(false);
          onDone();
        }}
      >
        <ul className="max-h-[50dvh] space-y-1 overflow-y-auto text-sm" data-testid="lock-all-list">
          {ready.map((r) => {
            const res = reconcile(r.declaration!, { cash: r.recon!.expectedCash!, card: r.recon!.expectedCard! });
            return (
              <li key={r.userId} className="rounded-lg border p-2">
                <p className="font-medium">{r.fullName}</p>
                <p className="text-muted-foreground">{res.summary}</p>
              </li>
            );
          })}
        </ul>
      </ConfirmDialog>
    </>
  );
}
