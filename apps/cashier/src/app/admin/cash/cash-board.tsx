"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Check, ChevronDown, Clock, Loader2, Lock, LockKeyhole, PencilLine, Send, ShieldCheck, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { cancelCashRequest, reopenCash, requestCashEdit, requestCashLock, requestCashLockAll, saveVistaFigures } from "@/actions/cash";
import { AutoRefresh } from "@/components/auto-refresh";
import { Breakdown, CashStatusBadge, OutcomeBadge, ResultTable } from "@/components/cash";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DeclarationEditor } from "@/components/declaration-editor";
import { applyKey, DOCKED_KEYPAD_SPACE, DockedKeypad, type KeypadKey, revealAboveKeypad, useCoarsePointer } from "@/components/keypad";
import { AreaLink, usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";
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
} from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";
import { addDays, formatDateTime, formatTime, getBusinessDate } from "@kg/core/dates";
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

/**
 * The table shows when the list itself has room for it (@5xl, 64rem), not the window: the sidebar takes part of that.
 * The smallest widths here, with the gaps and padding, must add up to 64rem or less, or the last column sticks out.
 */
const COLS =
  "@5xl:grid-cols-[minmax(9rem,1.6fr)_minmax(5.75rem,1fr)_minmax(6rem,1fr)_minmax(6.5rem,0.9fr)_minmax(5.75rem,1fr)_minmax(6rem,1fr)_minmax(6.5rem,0.9fr)_minmax(6.5rem,0.9fr)_5.5rem]";
/** Without room for the table: one line each for cash and card (label | declared | Vista | difference). */
const SIDE = "grid grid-cols-[2.25rem_minmax(0,1.1fr)_minmax(0,1fr)_5.75rem] items-center gap-1.5 @5xl:contents";

type Filter = "all" | "todo" | "review" | "short" | "excess" | "locked";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "todo", label: "Not submitted" },
  { id: "review", label: "To review" },
  { id: "short", label: "Short" },
  { id: "excess", label: "Excess" },
  { id: "locked", label: "Locked" },
];

const subscribeNoop = () => () => {};
/** Vista figures typed on this device and not saved yet, by staff member. */
const vistaDraftKey = (date: string) => `vista:${date}`;
const fixDraftKey = (declarationId: string) => `cash-fix:${declarationId}`;

/** `approval`: Settings → staff OK before locking (on: Lock sends a request; off: Lock locks now and tells the staff member). */
export function CashBoard(props: { date: string; rows: AdminCashRow[]; approval: boolean; report: boolean }) {
  // Rendered again after hydration, with this device's unsaved Vista figures.
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  return <CashBoardInner key={hydrated ? "client" : "server"} restore={hydrated} {...props} />;
}

function CashBoardInner({
  date,
  rows,
  restore,
  approval,
  report,
}: {
  date: string;
  rows: AdminCashRow[];
  restore: boolean;
  approval: boolean;
  /** The day's Vista report is uploaded: the list is the people in it. */
  report: boolean;
}) {
  const router = useRouter();
  const { canEdit } = usePermit();
  const coarse = useCoarsePointer();

  // Vista figures as typed. Adopts the server's values for rows not being edited here.
  const [restored] = useState(() => (restore ? loadDraft<Record<string, VistaText>>(vistaDraftKey(date)) : null) ?? {});
  const [vista, setVista] = useState<Record<string, VistaText>>(() =>
    Object.fromEntries(rows.map((r) => [r.userId, vistaEditable(r, canEdit) && restored[r.userId] ? restored[r.userId] : serverText(r)])),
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
        .filter((r) => vistaEditable(r, canEdit) && restored[r.userId])
        .filter((r) => !sameText(restored[r.userId].cash, serverText(r).cash) || !sameText(restored[r.userId].card, serverText(r).card))
        .map((r) => [r.userId, "saving" as const]),
    ),
  );
  const [saveState, setSaveState] = useState<Record<string, SaveState>>(initialSaveState);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [active, setActive] = useState<{ userId: string; field: Field } | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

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
    if (!restore || !canEdit) return;
    const unsaved = Object.fromEntries(
      rows
        .filter((r) => vistaEditable(r, canEdit) && vista[r.userId])
        .filter((r) => !sameText(vista[r.userId].cash, serverText(r).cash) || !sameText(vista[r.userId].card, serverText(r).card))
        .map((r) => [r.userId, vista[r.userId]]),
    );
    if (Object.keys(unsaved).length) saveDraft(vistaDraftKey(date), unsaved);
    else clearDraft(vistaDraftKey(date));
  }, [restore, canEdit, rows, vista, date]);

  // Save the figures restored from a previous visit (as if just typed).
  useEffect(() => {
    for (const userId of Object.keys(initialSaveState))
      timers.current.set(
        userId,
        setTimeout(() => void flush(userId), 0),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for what was restored on load
  }, []);

  // Phones: one keypad for the Vista fields (the correction editor has its own).
  // The result of each row as typed (Vista figures not saved yet included).
  const resultOf = (r: AdminCashRow) => {
    const c = parseOptionalAmount(vista[r.userId]?.cash ?? "");
    const k = parseOptionalAmount(vista[r.userId]?.card ?? "");
    return r.declaration && c.ok && k.ok && c.value !== null && k.value !== null ? reconcile(r.declaration, { cash: c.value, card: k.value }) : null;
  };
  const matches = (r: AdminCashRow, f: Filter) => {
    const d = r.declaration;
    if (f === "all") return true;
    if (f === "todo") return !d;
    if (f === "review") return !!d && d.status !== "LOCKED";
    if (f === "locked") return d?.status === "LOCKED";
    return resultOf(r)?.overallOutcome === f;
  };
  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, rows.filter((r) => matches(r, f.id)).length])) as Record<Filter, number>;
  const shown = rows.filter((r) => matches(r, filter));
  const fields = shown.filter((r) => vistaEditable(r, canEdit)).flatMap((r) => (["cash", "card"] as const).map((field) => ({ userId: r.userId, field })));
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

  const fixing = useHasDraftWithPrefix("cash-fix:") && canEdit;
  const busy = Object.values(saveState).includes("saving") || editing !== null || fixing || active !== null;

  // Day summary from saved figures.
  const declared = rows.filter((r) => r.declaration);
  const totalCash = declared.reduce((s, r) => s + r.declaration!.cash, 0);
  const totalCard = declared.reduce((s, r) => s + r.declaration!.card, 0);
  const withVista = rows.filter((r) => r.recon?.expectedCash != null && r.recon.expectedCard != null);
  const vistaCash = withVista.reduce((s, r) => s + r.recon!.expectedCash!, 0);
  const vistaCard = withVista.reduce((s, r) => s + r.recon!.expectedCard!, 0);
  const compared = rows.filter((r) => r.declaration && r.recon?.expectedCash != null && r.recon.expectedCard != null);
  const results = compared.map((r) => reconcile(r.declaration!, { cash: r.recon!.expectedCash!, card: r.recon!.expectedCard! }));
  const net = results.reduce((s, x) => s + x.overall, 0);
  const shortBy = results.filter((x) => x.overallOutcome === "short");
  const excessBy = results.filter((x) => x.overallOutcome === "excess");
  const missing = rows.filter((r) => !r.declaration);
  const locked = rows.filter((r) => r.declaration?.status === "LOCKED").length;
  // With staff OK off, a lock request sent earlier (still waiting) can be locked now too.
  const ready = rows.filter(
    (r) =>
      !r.own &&
      (r.declaration?.status === "SUBMITTED" || (!approval && r.declaration?.status === "LOCK_PENDING")) &&
      !r.changePending &&
      !r.voucherPending &&
      r.recon?.expectedCash != null &&
      r.recon.expectedCard != null &&
      sameText(vista[r.userId]?.cash ?? "", serverText(r).cash) &&
      sameText(vista[r.userId]?.card ?? "", serverText(r).card),
  );
  // Column totals for the rows shown (differences only where both sides are known).
  const typed = (text: string | undefined) => {
    const p = parseOptionalAmount(text ?? "");
    return p.ok ? p.value : null;
  };
  const sum = (f: (r: AdminCashRow) => number | null | undefined) => shown.reduce((t, r) => t + (f(r) ?? 0), 0);
  const shownResults = shown.map(resultOf).filter((x) => x !== null);
  const foot = {
    cash: sum((r) => r.declaration?.cash),
    card: sum((r) => r.declaration?.card),
    vCash: sum((r) => typed(vista[r.userId]?.cash)),
    vCard: sum((r) => typed(vista[r.userId]?.card)),
    cashDiff: shownResults.reduce((t, x) => t + x.cashDiff, 0),
    cardDiff: shownResults.reduce((t, x) => t + x.cardDiff, 0),
    overall: shownResults.reduce((t, x) => t + x.overall, 0),
  };
  const pct = (n: number) => (rows.length ? `${(n / rows.length) * 100}%` : "0%");

  return (
    <div className={cn("space-y-4", docked && DOCKED_KEYPAD_SPACE)}>
      <AutoRefresh seconds={20} paused={busy} />

      <section className="grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 xl:grid-cols-4" data-testid="cash-day-summary">
        <Stat label="Declared" value={formatRupees(totalCash + totalCard)} hint={`Cash ${formatRupees(totalCash)} · Card ${formatRupees(totalCard)}`} />
        <Stat label="Vista" value={formatRupees(vistaCash + vistaCard)} hint={`Cash ${formatRupees(vistaCash)} · Card ${formatRupees(vistaCard)}`} />
        <div className="bg-card p-4">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Net result</p>
          <div className="mt-1.5 flex min-h-8 items-center">
            {compared.length ? <OutcomeBadge diff={net} className="h-8 px-3 text-base" /> : <span className="text-lg text-muted-foreground">—</span>}
          </div>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            {compared.length
              ? `${shortBy.length} short (${formatRupees(Math.abs(shortBy.reduce((t, x) => t + x.overall, 0)))}) · ${excessBy.length} excess (${formatRupees(excessBy.reduce((t, x) => t + x.overall, 0))})`
              : "Nobody compared yet"}
          </p>
        </div>
        <div className="bg-card p-4">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Progress</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {declared.length}
            <span className="text-base font-normal text-muted-foreground"> / {rows.length} submitted</span>
          </p>
          <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className="bg-success" style={{ width: pct(locked) }} />
            <span className="bg-primary" style={{ width: pct(declared.length - locked) }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
            {locked} locked · {declared.length - locked} to review · {missing.length} waiting
          </p>
        </div>
      </section>

      {missing.length > 0 && (
        <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2.5 text-sm" data-testid="cash-missing">
          <Clock className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            <span className="font-medium text-warning">Waiting for {missing.length}:</span> {missing.map((r) => r.fullName).join(", ")}
          </span>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl border bg-muted/40 p-1" role="tablist" aria-label="Show">
          {FILTERS.filter((f) => f.id === "all" || counts[f.id] > 0 || filter === f.id).map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              data-testid={`cash-filter-${f.id}`}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                filter === f.id && "bg-card text-foreground shadow-sm",
              )}
            >
              {f.label}
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{counts[f.id]}</span>
            </button>
          ))}
        </div>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground" data-testid="cash-lock-mode">
          {approval ? <ShieldCheck className="size-3.5 shrink-0" /> : <BellRing className="size-3.5 shrink-0" />}
          {approval ? "Staff confirm before a record locks" : "Direct lock"}
          <span aria-hidden>·</span>
          <AreaLink area="settings" href="/admin/settings?tab=cash" className="text-primary hover:underline">
            Settings
          </AreaLink>
        </p>
      </div>

      {canEdit && ready.length > 0 && <LockAll date={date} ready={ready} approval={approval} onDone={() => router.refresh()} />}

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground" data-testid="cash-empty">
          {report
            ? "Nobody in Vista's report took cash or card, and nobody has declared."
            : "Nobody has declared yet. Upload Vista's Cashier Shift Summary to list the people who billed."}
        </div>
      ) : (
        // No overflow-hidden here: it would stop the correction's totals bar from sticking.
        <div className="@container rounded-2xl border bg-card shadow-xs">
          <div className={cn("hidden gap-x-2 rounded-t-2xl border-b bg-muted/40 px-4 pt-2.5 text-xs font-medium text-muted-foreground @5xl:grid", COLS)}>
            <span />
            <span className="col-span-3 border-b pb-1 text-center tracking-wide uppercase">Cash</span>
            <span className="col-span-3 border-b pb-1 text-center tracking-wide uppercase">Card</span>
            <span />
            <span />
          </div>
          <div className={cn("hidden gap-x-2 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground @5xl:grid", COLS)}>
            <span>Staff</span>
            <span className="text-right">Declared</span>
            <span>Vista</span>
            <span className="text-right">Difference</span>
            <span className="text-right">Declared</span>
            <span>Vista</span>
            <span className="text-right">Difference</span>
            <span className="text-right">Overall</span>
            <span />
          </div>
          {shown.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">Nobody here.</p>
          ) : (
            <ul className="divide-y">
              {shown.map((r) => (
                <Person
                  key={r.userId}
                  row={r}
                  date={date}
                  report={report}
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
          )}
          {shown.length > 1 && (
            <div
              className={cn("hidden items-center gap-x-2 rounded-b-2xl border-t-2 bg-muted/40 px-4 py-3 text-sm font-semibold tabular-nums @5xl:grid", COLS)}
              data-testid="cash-totals"
            >
              <span>Total{filter !== "all" ? ` (${FILTERS.find((f) => f.id === filter)!.label.toLowerCase()})` : ""}</span>
              <span className="text-right">{formatRupees(foot.cash)}</span>
              <span className="pl-3">{formatRupees(foot.vCash)}</span>
              <span className="text-right">{shownResults.length ? <OutcomeBadge diff={foot.cashDiff} /> : "—"}</span>
              <span className="text-right">{formatRupees(foot.card)}</span>
              <span className="pl-3">{formatRupees(foot.vCard)}</span>
              <span className="text-right">{shownResults.length ? <OutcomeBadge diff={foot.cardDiff} /> : "—"}</span>
              <span className="text-right">{shownResults.length ? <OutcomeBadge diff={foot.overall} /> : "—"}</span>
              <span />
            </div>
          )}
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

/** Vista figures can be typed until a request is sent (and never once locked), never by the person themselves. */
const vistaEditable = (r: AdminCashRow, canEdit: boolean) => canEdit && !r.own && ((!r.declaration && !r.weekOff) || r.declaration?.status === "SUBMITTED");

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-card p-4">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground tabular-nums">{hint}</p>}
    </div>
  );
}

function Person({
  row,
  date,
  report,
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
  report: boolean;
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
  const { canEdit } = usePermit();
  const d = row.declaration;
  // An unsaved correction reopens after a reload, Back or a closed browser.
  const hasFix = useHasDraft(canEdit && d?.status === "SUBMITTED" ? fixDraftKey(d.id) : null, d ? String(d.version) : null);
  const cash = parseOptionalAmount(vista.cash);
  const card = parseOptionalAmount(vista.card);
  const vCash = cash.ok ? cash.value : null;
  const vCard = card.ok ? card.value : null;
  const both = vCash !== null && vCard !== null;
  const result = d && both ? reconcile(d, { cash: vCash, card: vCard }) : null;
  const editable = vistaEditable(row, canEdit);
  const slug = row.username;

  const vistaInput = (field: Field) => {
    const p = field === "cash" ? cash : card;
    return (
      <div className="min-w-0 space-y-0.5">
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
            "h-9 bg-background text-right tabular-nums disabled:bg-muted/40 disabled:opacity-100",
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

  const accent = !d
    ? "border-l-muted-foreground/30"
    : result
      ? { short: "border-l-destructive", excess: "border-l-warning", balanced: "border-l-success" }[result.overallOutcome]
      : "border-l-primary/50";

  return (
    <li data-person data-testid={`cash-row-${slug}`} className={cn("border-l-4", accent, open && "bg-muted/20")}>
      <div className={cn("grid grid-cols-1 items-center gap-x-2 gap-y-2 px-4 py-3", COLS)}>
        <div className="flex min-w-0 items-start justify-between gap-3 @5xl:block">
          <div className="min-w-0">
            <p className="truncate font-medium">{row.fullName}</p>
            <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
              <span className="tabular-nums">{row.username}</span>
              {row.shift ? (
                <>
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1" title={shiftHours(row.shift)}>
                    <span className={cn("size-2 shrink-0 rounded-full", colorOf(row.shift.color).dot)} aria-hidden />
                    {row.shift.name}
                  </span>
                </>
              ) : (
                <span>· {row.officer ? row.roleName : row.weekOff ? "Week off" : "not on the roster"}</span>
              )}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              <CashStatusBadge status={d?.status ?? null} />
              {row.own && (
                <span
                  className="inline-flex h-6 items-center rounded-full border border-primary/30 bg-primary/10 px-2 text-xs font-medium text-primary"
                  data-testid={`own-cash-${slug}`}
                  title="Someone else with Cash & Card access reconciles and locks it"
                >
                  Your own cash
                </span>
              )}
              {report && !row.vista && (
                <span
                  className="inline-flex h-6 items-center rounded-full border border-warning/30 bg-warning/10 px-2 text-xs font-medium text-warning"
                  data-testid={`not-in-vista-${slug}`}
                >
                  Not in Vista report
                </span>
              )}
            </div>
          </div>
          <div className="shrink-0 text-right @5xl:hidden">
            <p className="text-xs text-muted-foreground">Overall</p>
            {result ? <OutcomeBadge diff={result.overall} /> : <span className="text-muted-foreground">—</span>}
          </div>
        </div>
        <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)_6.25rem] gap-2 text-xs text-muted-foreground @5xl:hidden">
          <span />
          <span className="text-right">Declared</span>
          <span className="text-right">Vista</span>
          <span className="text-right">Difference</span>
        </div>
        <div className={SIDE}>
          <span className="text-xs font-medium text-muted-foreground @5xl:hidden">Cash</span>
          <Amount value={d?.cash ?? null} testId={`declared-cash-${slug}`} />
          {vistaInput("cash")}
          <Diff diff={result?.cashDiff ?? null} testId={`diff-cash-${slug}`} />
        </div>
        <div className={SIDE}>
          <span className="text-xs font-medium text-muted-foreground @5xl:hidden">Card</span>
          <Amount value={d?.card ?? null} testId={`declared-card-${slug}`} />
          {vistaInput("card")}
          <Diff diff={result?.cardDiff ?? null} testId={`diff-card-${slug}`} />
        </div>
        <div className="hidden text-right @5xl:block" data-testid={`diff-overall-${slug}`}>
          {result ? <OutcomeBadge diff={result.overall} className="font-semibold" /> : <span className="text-muted-foreground">—</span>}
        </div>
        <div className="flex items-center justify-between gap-2 @5xl:flex-col @5xl:items-end">
          <SaveBadge state={saveState} />
          {d && (
            <Button variant={open ? "secondary" : "outline"} size="sm" onClick={onToggle} aria-expanded={open} data-testid={`details-${slug}`}>
              {open ? "Close" : "Details"} <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
            </Button>
          )}
        </div>
        {(!d || (result && !open)) && (
          <p className={cn("col-span-full text-sm", d && "@5xl:hidden")} data-testid={`summary-${slug}`}>
            {!d ? (
              <NotSubmitted row={row} date={date} />
            ) : (
              <span
                className={cn(
                  result!.overallOutcome === "short" ? "text-destructive" : result!.overallOutcome === "excess" ? "text-warning" : "text-success",
                  "font-medium",
                )}
              >
                {result!.summary}
              </span>
            )}
          </p>
        )}
        {d && !result && (
          <p className="col-span-full text-xs text-muted-foreground @5xl:hidden" data-testid={`summary-${slug}`}>
            Awaiting Vista figures
          </p>
        )}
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
  const { canEdit } = usePermit();
  const w = row.window;
  const today = getBusinessDate();
  const canReopen = canEdit && !row.own && date <= today && date >= addDays(today, -1) && !row.weekOff;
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
      <span className="font-medium text-warning">Not submitted yet.</span>
      {when && (
        <span className="text-muted-foreground" data-testid={`cash-window-${row.username}`}>
          {when}
        </span>
      )}
      {canReopen &&
        (w.state === "CLOSED" || w.reopenedUntil) &&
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

function Amount({ value, testId }: { value: number | null; testId: string }) {
  return (
    <span className="whitespace-nowrap text-right text-[13px] font-medium tabular-nums sm:text-sm @min-[70rem]:text-base" data-testid={testId}>
      {value === null ? <span className="text-muted-foreground">—</span> : formatRupees(value)}
    </span>
  );
}

function Diff({ diff, testId }: { diff: number | null; testId: string }) {
  return (
    <div className="text-right" data-testid={testId}>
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
  const { canEdit } = usePermit();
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
              Locked without {row.fullName}&apos;s OK. {d.notice.seenAt ? `They saw it ${formatDateTime(d.notice.seenAt)}.` : "They have not seen it yet."}
            </p>
          )}
        </div>
      ) : d.pending ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
          <span className="flex items-center gap-2 font-medium text-warning">
            <Send className="size-4" />
            {d.pending.kind === "EDIT" ? `Awaiting ${row.fullName}'s approval` : `Awaiting ${row.fullName}'s confirmation`}
          </span>
          {canEdit && !row.own && (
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
          )}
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
              voucher={d.voucher}
            />
          ) : (
            <Breakdown counts={d.counts} card={d.card} change={d.change} changeTo={row.changeTo ?? undefined} voucher={d.voucher} />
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

      {!canEdit ? null : d.status === "SUBMITTED" && row.own ? (
        <p className="text-sm text-muted-foreground" data-testid={`own-cash-note-${slug}`}>
          This is your own cash, so someone else with Cash & Card access enters its Vista figures, corrects it and locks it.
        </p>
      ) : (
        d.status === "SUBMITTED" &&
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
        ))
      )}

      {savedVista && (
        <ConfirmDialog
          open={confirmLock}
          onOpenChange={setConfirmLock}
          title={`Lock ${row.fullName}'s cash for ${date.split("-").reverse().join("-")}?`}
          description={approval ? `Locks when ${row.fullName} confirms. This cannot be undone.` : "This cannot be undone."}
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
function Correction({ row, vistaCash, vistaCard, onClose }: { row: AdminCashRow; vistaCash: number | null; vistaCard: number | null; onClose: () => void }) {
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
  // The change cash handed over and the vouchers are part of the cash; the correction edits notes, coins and card only.
  const parsed = typed.ok
    ? { ok: true as const, figures: { ...typed.figures, cash: typed.figures.cash + d.change + d.voucher, change: d.change, voucher: d.voucher } }
    : typed;
  const changed = parsed.ok && (parsed.figures.card !== d.card || Object.entries(parsed.figures.counts).some(([k, n]) => (d.counts[Number(k)] ?? 0) !== n));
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
    <div
      className={cn("space-y-3 rounded-xl border-2 border-primary/30 bg-card p-3", keypad && DOCKED_KEYPAD_SPACE)}
      data-testid={`correction-${row.username}`}
    >
      <h3 className="font-medium">Correct {row.fullName}&apos;s figures</h3>
      {stale && (
        <p className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">
          {row.fullName}&apos;s record changed since you started. Close and reopen the correction.
        </p>
      )}
      {d.change > 0 && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-testid="correction-change">
          Excludes {formatRupees(d.change)} change cash handed to {row.changeTo ?? "another staff member"}.
        </p>
      )}
      {d.voucher > 0 && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-testid="correction-voucher">
          Excludes {formatRupees(d.voucher)} in vouchers (checked separately).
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
              voucher={d.voucher}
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
        description={approval ? "Each record locks when its owner confirms. This cannot be undone." : "This cannot be undone."}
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
