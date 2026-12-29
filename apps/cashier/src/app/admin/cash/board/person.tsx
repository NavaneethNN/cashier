"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "cn";
import { CashStatusBadge, OutcomeBadge } from "@/components/cash";
import { usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";
import { clearDraft, useHasDraft } from "@/lib/drafts";
import { parseOptionalAmount, reconcile } from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";
import { colorOf, shiftHours } from "@/lib/shifts";
import { Details } from "./details";
import { fixDraftKey } from "./drafts";
import { Amount, Diff, SaveBadge } from "./figures";
import { COLS, SIDE } from "./columns";
import { NotSubmitted } from "./not-submitted";
import { type Field, type SaveState, vistaEditable, type VistaText } from "./vista";

export function Person({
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
