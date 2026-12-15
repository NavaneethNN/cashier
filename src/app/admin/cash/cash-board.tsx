"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BellRing,
  Check,
  ChevronDown,
  Loader2,
  Lock,
  LockKeyhole,
  MonitorCheck,
  PencilLine,
  Scale,
  Send,
  ShieldCheck,
  Undo2,
  Users,
  Wallet,
  X,
} from "lucide-react";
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
  outcome,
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

/** Wide screens: Staff | Cash declared, Vista, difference | Card declared, Vista, difference | Net | actions. */
const COLS = "xl:grid-cols-[minmax(10rem,1.4fr)_repeat(2,minmax(5.5rem,1fr)_minmax(6.5rem,1fr)_minmax(5.5rem,1fr))_minmax(7rem,1fr)_4.5rem]";

const subscribeNoop = () => () => {};
/** Vista figures typed on this device and not saved yet, by staff member. */
const vistaDraftKey = (date: string) => `vista:${date}`;
const fixDraftKey = (declarationId: string) => `cash-fix:${declarationId}`;

/** `approval`: Settings → staff OK before locking (on: Lock sends a request; off: Lock locks now and tells the staff member). */
export function CashBoard(props: { date: string; rows: AdminCashRow[]; approval: boolean; hasReport: boolean }) {
  // Rendered again after hydration, with this device's unsaved Vista figures.
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  return <CashBoardInner key={hydrated ? "client" : "server"} restore={hydrated} {...props} />;
}

function CashBoardInner({
  date,
  rows,
  restore,
  approval,
  hasReport,
}: {
  date: string;
  rows: AdminCashRow[];
  restore: boolean;
  approval: boolean;
  hasReport: boolean;
}) {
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
  const results = new Map(
    rows.flatMap((r) =>
      r.declaration && r.recon?.expectedCash != null && r.recon.expectedCard != null
        ? [[r.userId, reconcile(r.declaration, { cash: r.recon.expectedCash, card: r.recon.expectedCard })] as const]
        : [],
    ),
  );
  const declared = rows.filter((r) => r.declaration);
  const totalCash = declared.reduce((s, r) => s + r.declaration!.cash, 0);
  const totalCard = declared.reduce((s, r) => s + r.declaration!.card, 0);
  const vistaCash = rows.reduce((s, r) => s + (r.recon?.expectedCash ?? 0), 0);
  const vistaCard = rows.reduce((s, r) => s + (r.recon?.expectedCard ?? 0), 0);
  const net = [...results.values()].reduce((s, x) => s + x.overall, 0);
  const tally = { short: 0, excess: 0, balanced: 0 };
  for (const x of results.values()) tally[outcome(x.overall)]++;
  // With a Vista report, the people in it must declare; anyone else listed declared anyway.
  const expected = hasReport ? rows.filter((r) => r.vista) : rows;
  const submitted = expected.filter((r) => r.declaration).length;
  const locked = expected.filter((r) => r.declaration?.status === "LOCKED").length;
  const waiting = expected.filter((r) => !r.declaration).length;
  // With staff OK off, a lock request sent earlier (still waiting) can be locked now too.
  const ready = rows.filter(
    (r) =>
      (r.declaration?.status === "SUBMITTED" || (!approval && r.declaration?.status === "LOCK_PENDING")) &&
      r.recon?.expectedCash != null &&
      r.recon.expectedCard != null &&
      sameText(vista[r.userId]?.cash ?? "", serverText(r).cash) &&
      sameText(vista[r.userId]?.card ?? "", serverText(r).card),
  );

  const [filter, setFilter] = useState<Filter>("all");
  const inFilter = (r: AdminCashRow, f: Filter) => {
    const res = results.get(r.userId);
    switch (f) {
      case "waiting":
        return !r.declaration;
      case "review":
        return !!r.declaration && r.declaration.status !== "LOCKED";
      case "short":
        return res?.overallOutcome === "short";
      case "excess":
        return res?.overallOutcome === "excess";
      case "locked":
        return r.declaration?.status === "LOCKED";
      default:
        return true;
    }
  };
  const shown = rows.filter((r) => inFilter(r, filter) || r.userId === open || r.userId === editing);
  const main = hasReport ? shown.filter((r) => r.vista) : shown;
  const extra = hasReport ? shown.filter((r) => !r.vista) : [];
  const person = (r: AdminCashRow) => (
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
  );

  return (
    <div className={cn("space-y-4", docked && DOCKED_KEYPAD_SPACE)}>
      <AutoRefresh seconds={20} paused={busy} />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="cash-day-summary">
        <Tile icon={Wallet} label="Declared by staff" value={formatRupees(totalCash + totalCard)}>
          <Split cash={totalCash} card={totalCard} />
        </Tile>
        <Tile icon={MonitorCheck} label="Vista" value={formatRupees(vistaCash + vistaCard)}>
          <Split cash={vistaCash} card={vistaCard} />
        </Tile>
        <Tile
          icon={Scale}
          label="Net difference"
          value={results.size ? outcomeText(net) : "—"}
          valueClass={results.size ? OUTCOME_TEXT[outcome(net)] : "text-muted-foreground"}
          testId="cash-net"
        >
          {results.size ? (
            <span className="flex flex-wrap gap-x-3 gap-y-0.5">
              <span className="text-destructive">{tally.short} short</span>
              <span className="text-warning">{tally.excess} excess</span>
              <span className="text-success">{tally.balanced} balanced</span>
            </span>
          ) : (
            "Shown once declarations and Vista figures are in"
          )}
        </Tile>
        <Tile icon={Users} label={hasReport ? "Submitted (in Vista)" : "Submitted"} value={hasReport ? `${submitted} of ${expected.length}` : String(submitted)} testId="cash-progress">
          {hasReport && expected.length > 0 && (
            <span className="mb-1.5 flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span className="bg-success" style={{ width: `${(locked / expected.length) * 100}%` }} />
              <span className="bg-primary" style={{ width: `${((submitted - locked) / expected.length) * 100}%` }} />
            </span>
          )}
          {locked} locked{hasReport ? ` · ${waiting} waiting` : ""}
        </Tile>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl border bg-card p-1" role="tablist" aria-label="Show" data-testid="cash-filter">
          {FILTERS.filter((f) => f.id !== "waiting" || hasReport).map((f) => {
            const n = rows.filter((r) => inFilter(r, f.id)).length;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                data-testid={`cash-filter-${f.id}`}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                  filter === f.id && "bg-primary/10 text-primary hover:text-primary",
                )}
              >
                {f.label}
                <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/admin/settings"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            data-testid="cash-lock-mode"
            title="Change in Settings"
          >
            {approval ? <ShieldCheck className="size-4 shrink-0" /> : <BellRing className="size-4 shrink-0" />}
            {approval ? "Staff confirm before locking" : "Direct lock"}
          </Link>
          {ready.length > 0 && <LockAll date={date} ready={ready} approval={approval} onDone={() => router.refresh()} />}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-card p-10 text-center" data-testid="cash-empty">
          <p className="font-medium">{hasReport ? "No one took cash or card in the Vista report" : "No declarations yet"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {hasReport ? "Nobody needs to declare for this date." : "Staff declarations for this date will appear here."}
          </p>
        </div>
      ) : (
        // No overflow-hidden here: it would stop the correction's totals bar from sticking.
        <div className="rounded-2xl border bg-card shadow-xs">
          <div className="hidden rounded-t-2xl border-b bg-muted/40 text-xs font-medium text-muted-foreground xl:block">
            <div className={cn("grid gap-x-2 px-4 pt-2", COLS)}>
              <span />
              <span className="col-span-3 border-b pb-1 text-center">Cash</span>
              <span className="col-span-3 border-b pb-1 text-center">Card</span>
              <span />
              <span />
            </div>
            <div className={cn("grid gap-x-2 px-4 py-2", COLS)}>
              <span>Staff</span>
              <span className="text-right">Declared</span>
              <span className="text-right">Vista</span>
              <span className="text-right" title="Declared − Vista: − short, + excess">Difference</span>
              <span className="text-right">Declared</span>
              <span className="text-right">Vista</span>
              <span className="text-right" title="Declared − Vista: − short, + excess">Difference</span>
              <span className="text-right">Net</span>
              <span />
            </div>
          </div>
          <ul className="divide-y">
            {main.map(person)}
            {extra.length > 0 && (
              <li className="bg-muted/40 px-4 py-2 text-xs text-muted-foreground" data-testid="cash-extra-heading">
                <span className="font-medium text-foreground">Not in the Vista report</span> · declared, but took no cash or card in Vista
              </li>
            )}
            {extra.map(person)}
            {shown.length === 0 && <li className="p-8 text-center text-sm text-muted-foreground">Nobody here.</li>}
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

type Filter = "all" | "waiting" | "review" | "short" | "excess" | "locked";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "waiting", label: "Not submitted" },
  { id: "review", label: "To lock" },
  { id: "short", label: "Short" },
  { id: "excess", label: "Excess" },
  { id: "locked", label: "Locked" },
];

const OUTCOME_TEXT = { short: "text-destructive", excess: "text-warning", balanced: "text-success" } as const;
const outcomeText = (diff: number) => (diff === 0 ? "Balanced" : `${formatRupees(Math.abs(diff))} ${outcome(diff)}`);

/** Vista figures can be typed until a request is sent (and never once locked). */
const vistaEditable = (r: AdminCashRow) => (!r.declaration && !r.weekOff) || r.declaration?.status === "SUBMITTED";

function Tile({
  icon: Icon,
  label,
  value,
  valueClass,
  testId,
  children,
}: {
  icon: typeof Wallet;
  label: string;
  value: string;
  valueClass?: string;
  testId?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-xs" data-testid={testId}>
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className="size-4" aria-hidden />
        {label}
      </p>
      <p className={cn("mt-1.5 text-2xl font-semibold tracking-tight tabular-nums", valueClass)}>{value}</p>
      {children && <div className="mt-1 text-xs text-muted-foreground tabular-nums">{children}</div>}
    </div>
  );
}

function Split({ cash, card }: { cash: number; card: number }) {
  return (
    <span className="flex flex-wrap gap-x-3">
      <span>Cash {formatRupees(cash)}</span>
      <span>Card {formatRupees(card)}</span>
    </span>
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
    // Locked or waiting for the staff member: the saved figure, as text.
    if (!editable) {
      const saved = field === "cash" ? row.recon?.expectedCash : row.recon?.expectedCard;
      return (
        <span className="text-right tabular-nums" data-testid={`vista-${field}-${slug}`}>
          {saved == null ? <span className="text-muted-foreground/60">—</span> : formatRupees(saved)}
        </span>
      );
    }
    return (
      <div className="min-w-0">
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
            "h-9 text-right tabular-nums",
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
    <li data-person data-testid={`cash-row-${slug}`} className="relative">
      {result && <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", ACCENT[result.overallOutcome])} />}
      <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3 px-4 py-3 xl:py-2.5", COLS)}>
        <div className="min-w-0">
          <p className="truncate font-medium" title={row.fullName}>
            {row.fullName}
          </p>
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={row.shift ? shiftHours(row.shift) : undefined}>
            <CashStatusBadge status={d?.status ?? null} className="h-5 shrink-0 px-1.5 text-[11px] [&_svg]:size-3" />
            <span className="tabular-nums">{row.username}</span>
            {row.shift && (
              <>
                <span aria-hidden>·</span>
                <span className={cn("size-2 shrink-0 rounded-full", colorOf(row.shift.color).dot)} aria-hidden />
                <span className="truncate xl:hidden 2xl:inline">{row.shift.name}</span>
              </>
            )}
            {row.weekOff ? " · Week off" : !row.shift && " · not on the roster"}
          </p>
        </div>

        {/* Phones: net and details at the top right. Wide screens: their own columns at the end. */}
        <div className="col-start-2 row-start-1 flex items-center gap-1.5 xl:hidden">
          {result ? <OutcomeBadge diff={result.overall} /> : null}
        </div>

        {/* Phones: a small Cash / Card table. Wide screens: the cells join the row's columns. */}
        <div className="col-span-2 grid grid-cols-[2.75rem_repeat(3,minmax(0,1fr))] items-center gap-x-2 gap-y-1.5 text-sm xl:contents">
          <span className="text-xs text-muted-foreground xl:hidden" />
          <span className="text-right text-xs text-muted-foreground xl:hidden">Declared</span>
          <span className="text-right text-xs text-muted-foreground xl:hidden">Vista</span>
          <span className="text-right text-xs text-muted-foreground xl:hidden">Difference</span>
          <span className="text-xs font-medium text-muted-foreground xl:hidden">Cash</span>
          <Amount value={d?.cash ?? null} testId={`declared-cash-${slug}`} />
          {vistaInput("cash")}
          <Diff diff={result?.cashDiff ?? null} testId={`diff-cash-${slug}`} />
          <span className="text-xs font-medium text-muted-foreground xl:hidden">Card</span>
          <Amount value={d?.card ?? null} testId={`declared-card-${slug}`} />
          {vistaInput("card")}
          <Diff diff={result?.cardDiff ?? null} testId={`diff-card-${slug}`} />
        </div>

        <div className="hidden text-right xl:block" data-testid={`diff-overall-${slug}`}>
          {result ? <OutcomeBadge diff={result.overall} /> : <span className="text-muted-foreground/60">—</span>}
        </div>
        <div className="col-span-2 flex items-center justify-between gap-2 xl:col-span-1 xl:justify-end">
          <SaveBadge state={saveState} />
          {d && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onToggle}
              aria-expanded={open}
              aria-label={`Details for ${row.fullName}`}
              data-testid={`details-${slug}`}
              className="ml-auto xl:ml-0"
            >
              <span className="xl:sr-only">Details</span>
              <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
            </Button>
          )}
        </div>
        {!d && (
          <p className="col-span-full -mt-1 text-xs" data-testid={`summary-${slug}`}>
            <NotSubmitted row={row} date={date} />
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
  const w = row.window;
  const today = getBusinessDate();
  const canReopen = date <= today && date >= addDays(today, -1) && !row.weekOff;
  const when =
    w.state === "NOT_YET" && w.opensAt
      ? `Declaration opens at ${formatClock(row.shift!.startMinute)}`
      : w.state === "OPEN"
        ? `${w.reopenedUntil ? "Reopened: can" : "Can"} declare until ${formatTime(w.closesAt)}`
        : w.state === "CLOSED"
          ? `Declaration closed at ${formatTime(w.closesAt)}`
          : w.state === "WEEK_OFF"
            ? "On week off in the roster: change the roster so they can declare"
            : "";
  return (
    <span className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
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
          <Button size="xs" variant="outline" onClick={() => setChoosing(true)} data-testid={`reopen-${row.username}`}>
            <Undo2 /> {w.reopenedUntil ? "Extend" : "Reopen"}
          </Button>
        ))}
    </span>
  );
}

const ACCENT = { short: "bg-destructive", excess: "bg-warning", balanced: "bg-success" } as const;

function Amount({ value, testId }: { value: number | null; testId: string }) {
  return (
    <span className="text-right font-medium tabular-nums" data-testid={testId}>
      {value === null ? <span className="text-muted-foreground/60">—</span> : formatRupees(value)}
    </span>
  );
}

/** Declared − Vista as a signed amount: − short (red), + excess (amber), Balanced (green). */
function Diff({ diff, testId }: { diff: number | null; testId: string }) {
  if (diff === null)
    return (
      <span className="text-right text-muted-foreground/60" data-testid={testId}>
        —
      </span>
    );
  const o = outcome(diff);
  return (
    <span
      className={cn("text-right text-sm font-medium whitespace-nowrap tabular-nums", OUTCOME_TEXT[o])}
      title={o === "balanced" ? "Balanced" : `${formatRupees(Math.abs(diff))} ${o}`}
      data-testid={testId}
    >
      {o === "balanced" ? "Balanced" : `${o === "short" ? "−" : "+"}${formatRupees(Math.abs(diff))}`}
    </span>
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
    <span
      className={cn("inline-flex items-center gap-1 text-xs font-medium", map.cls)}
      aria-live="polite"
      title={map.text}
      data-testid="vista-save-state"
    >
      {map.icon}
      <span className={cn(state === "saved" && "xl:sr-only")}>{map.text}</span>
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
      <Button
        onClick={() => setOpen(true)}
        data-testid="lock-all"
        title={`Submitted${approval ? "" : " or waiting for OK"}, with Vista figures saved`}
      >
        <Lock /> Lock all ready ({ready.length})
      </Button>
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
