"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Clock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { saveVistaFigures } from "@/actions/cash";
import { AutoRefresh } from "@/components/auto-refresh";
import { OutcomeBadge } from "@/components/cash";
import { applyKey, DOCKED_KEYPAD_SPACE, DockedKeypad, type KeypadKey, revealAboveKeypad, useCoarsePointer } from "@/components/keypad";
import { AreaLink, usePermit } from "@/components/permit";
import { clearDraft, loadDraft, saveDraft, useHasDraftWithPrefix } from "@/lib/drafts";
import { formatRupees, parseOptionalAmount, reconcile } from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";
import { vistaDraftKey } from "./board/drafts";
import { type Filter, FILTERS } from "./board/filters";
import { COLS } from "./board/columns";
import { LockAll } from "./board/lock-all";
import { Person } from "./board/person";
import { type Field, sameText, type SaveState, serverText, vistaEditable, type VistaText } from "./board/vista";

const subscribeNoop = () => () => {};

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

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-card p-4">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground tabular-nums">{hint}</p>}
    </div>
  );
}
