"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { BellRing, ShieldCheck } from "lucide-react";
import { cn } from "cn";
import { AutoRefresh } from "@/components/auto-refresh";
import { applyKey, DOCKED_KEYPAD_SPACE, DockedKeypad, type KeypadKey, revealAboveKeypad, useCoarsePointer } from "@/components/keypad";
import { AreaLink, usePermit } from "@/components/permit";
import { useHasDraftWithPrefix } from "@/lib/drafts";
import { parseOptionalAmount, reconcile } from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";
import { DaySummary } from "./board/day-summary";
import { type Filter, FILTERS } from "./board/filters";
import { LockAll } from "./board/lock-all";
import { Person } from "./board/person";
import { TableHead, Totals } from "./board/table";
import { useVistaFigures } from "./board/use-vista-figures";
import { type Field, sameText, serverText, vistaEditable } from "./board/vista";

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

  const { vista, saveState, changeVista } = useVistaFigures({ date, rows, restore, canEdit });
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [active, setActive] = useState<{ userId: string; field: Field } | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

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
  const shownResults = shown.map(resultOf).filter((x) => x !== null);

  return (
    <div className={cn("space-y-4", docked && DOCKED_KEYPAD_SPACE)}>
      <AutoRefresh seconds={20} paused={busy} />

      <DaySummary rows={rows} />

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
          <TableHead />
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
          {shown.length > 1 && <Totals shown={shown} shownResults={shownResults} vista={vista} filter={filter} />}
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
