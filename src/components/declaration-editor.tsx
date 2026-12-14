"use client";

import { useEffect, useState } from "react";
import { cn } from "cn";
import { applyKey, DockedKeypad, type KeypadKey, revealAboveKeypad, useCoarsePointer } from "@/components/keypad";
import { Input } from "@/components/ui/input";
import {
  type DeclarationInput,
  formatRupees,
  isTotalsValid,
  lineAmount,
  liveTotals,
  NOTES,
  noteLabel,
  parseAmount,
  parseCount,
} from "@/lib/cash";
import { isExpression } from "@/lib/quantity";

type FieldKey = `n:${number}` | "coins" | "card" | "change";
const BASE_FIELDS: FieldKey[] = [...NOTES.map((d) => `n:${d}` as const), "coins", "card"];

function fieldText(v: DeclarationInput, key: FieldKey): string {
  if (key === "coins") return v.coins;
  if (key === "card") return v.card;
  if (key === "change") return v.change ?? "";
  return v.notes[key.slice(2)] ?? "";
}

function withField(v: DeclarationInput, key: FieldKey, text: string): DeclarationInput {
  if (key === "coins") return { ...v, coins: text };
  if (key === "card") return { ...v, card: text };
  if (key === "change") return { ...v, change: text };
  return { ...v, notes: { ...v.notes, [key.slice(2)]: text } };
}

const fieldLabel = (key: FieldKey) =>
  key === "coins" ? "Coins (amount)" : key === "card" ? "Card total" : key === "change" ? "Change cash" : `${noteLabel(Number(key.slice(2)))} notes`;

/** Someone change cash can be handed to. */
export type ChangeReceiver = { id: string; fullName: string; username: string; shiftName: string | null };

/** Server field-error key for an editor field. */
const errorKey = (key: FieldKey) => (key.startsWith("n:") ? `note:${key.slice(2)}` : key);

/**
 * Cash by note (₹500 × count = amount, live), coins and the card total, with
 * the totals always on screen. On phones the built-in keypad replaces the
 * system keyboard (inputMode "none"), and the field being typed is kept
 * between the totals bar and the keypad.
 */
export function DeclarationEditor({
  value,
  onChange,
  errors = {},
  disabled = false,
  stickyClass = "top-16",
  revealTop = 150,
  onKeypadChange,
  idPrefix = "cash",
  changeCash,
}: {
  value: DeclarationInput;
  onChange: (next: DeclarationInput) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
  /** Where the totals bar sticks (below the page's own sticky header). */
  stickyClass?: string;
  /** Pixels from the top of the screen that the totals bar and header cover. */
  revealTop?: number;
  onKeypadChange?: (open: boolean) => void;
  idPrefix?: string;
  /** Morning / Mid shifts: the Change cash field and who it goes to (people on an Evening shift). */
  changeCash?: { receivers: ChangeReceiver[] };
}) {
  const FIELDS: FieldKey[] = changeCash ? [...BASE_FIELDS, "change"] : BASE_FIELDS;
  const coarse = useCoarsePointer();
  const [active, setActive] = useState<FieldKey | null>(null);
  const docked = coarse && active !== null && !disabled;
  const index = active ? FIELDS.indexOf(active) : -1;
  const id = (key: FieldKey) => `${idPrefix}-${key.replace(":", "-")}`;

  useEffect(() => {
    onKeypadChange?.(docked);
  }, [docked, onKeypadChange]);
  useEffect(() => {
    if (docked && active) revealAboveKeypad(document.getElementById(id(active))?.closest("[data-row]"), revealTop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docked, active, revealTop]);

  const totals = liveTotals(value);
  const set = (key: FieldKey, text: string) => onChange(withField(value, key, text));
  const onKey = (key: KeypadKey) => {
    if (!active) return;
    set(active, applyKey(fieldText(value, active), key, active.startsWith("n:") ? 0 : 2));
  };
  const focus = (i: number) => document.getElementById(id(FIELDS[i]))?.focus({ preventScroll: true });

  const errorOf = (key: FieldKey) => {
    const text = fieldText(value, key);
    const p = key.startsWith("n:") ? parseCount(text) : parseAmount(text);
    return errors[errorKey(key)] ?? (p.ok ? null : p.error);
  };

  const input = (key: FieldKey, className: string) => {
    const err = errorOf(key);
    return (
      <Input
        id={id(key)}
        type="text"
        inputMode={coarse ? "none" : key.startsWith("n:") ? "numeric" : "decimal"}
        autoComplete="off"
        spellCheck={false}
        value={fieldText(value, key)}
        placeholder="0"
        disabled={disabled}
        aria-invalid={err ? true : undefined}
        aria-label={fieldLabel(key)}
        data-testid={`${idPrefix}-${key.replace(":", "-")}`}
        className={cn("h-11 text-right text-base font-semibold tabular-nums", active === key && docked && "ring-2 ring-primary", className)}
        onFocus={() => setActive(key)}
        onBlur={() => !coarse && setActive(null)}
        onChange={(e) => set(key, e.target.value.replace(/[^0-9.+\-− ]/g, ""))}
      />
    );
  };

  return (
    <div className="space-y-4">
      <div
        className={cn("sticky z-20 -mx-4 border-b bg-card/95 px-4 py-2 backdrop-blur sm:mx-0 sm:rounded-xl sm:border", stickyClass)}
        data-testid={`${idPrefix}-totals`}
        aria-live="polite"
      >
        <dl className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-center tabular-nums [&>div]:min-w-fit [&>div]:flex-1">
          <div>
            <dt className="text-xs text-muted-foreground">Cash total</dt>
            <dd className="font-semibold" data-testid={`${idPrefix}-total-cash`}>
              {formatRupees(totals.cash)}
            </dd>
            {totals.change > 0 && <dd className="text-[11px] leading-tight text-muted-foreground">incl. {formatRupees(totals.change)} change</dd>}
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Card total</dt>
            <dd className="font-semibold" data-testid={`${idPrefix}-total-card`}>
              {formatRupees(totals.card)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Grand total</dt>
            <dd className="font-semibold text-primary" data-testid={`${idPrefix}-total-grand`}>
              {formatRupees(totals.cash + totals.card)}
            </dd>
          </div>
        </dl>
        {!isTotalsValid(value) && <p className="mt-1 text-center text-xs text-destructive">Fix the highlighted fields.</p>}
      </div>

      <section className="rounded-2xl border bg-card p-3 sm:p-4">
        <h2 className="mb-2 text-sm font-medium text-muted-foreground">Cash</h2>
        <ul className="space-y-1.5">
          {NOTES.map((d) => {
            const key = `n:${d}` as const;
            const p = parseCount(fieldText(value, key));
            const err = errorOf(key);
            return (
              <li key={d} data-row className="rounded-lg">
                <label htmlFor={id(key)} className="grid grid-cols-[3.5rem_auto_1fr] items-center gap-2 sm:grid-cols-[4rem_auto_8rem_1fr]">
                  <span className="text-base font-semibold tabular-nums">{noteLabel(d)}</span>
                  <span className="text-muted-foreground">×</span>
                  {input(key, "w-24 sm:w-full")}
                  <span className="col-span-3 -mt-1 text-right text-sm tabular-nums sm:col-span-1 sm:mt-0" data-testid={`${idPrefix}-line-${d}`}>
                    {err ? (
                      <span className="text-xs text-destructive">{err}</span>
                    ) : (
                      <>
                        <span className="text-muted-foreground">= </span>
                        <span className="font-medium">{formatRupees(lineAmount(d, p.ok ? p.value : 0))}</span>
                      </>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
          <li data-row className="pt-1">
            <label htmlFor={id("coins")} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[4rem_auto_8rem_1fr]">
              <span className="font-semibold sm:col-span-2">Coins</span>
              {input("coins", "w-32 sm:w-full")}
              <span className="col-span-2 -mt-1 text-right text-sm tabular-nums sm:col-span-1 sm:mt-0">
                {errorOf("coins") ? (
                  <span className="text-xs text-destructive">{errorOf("coins")}</span>
                ) : isExpression(value.coins) ? (
                  <span className="text-muted-foreground">= {formatRupees(totals.coins)}</span>
                ) : (
                  <span className="text-xs text-muted-foreground">total amount in coins</span>
                )}
              </span>
            </label>
          </li>
        </ul>
      </section>

      <section className="rounded-2xl border bg-card p-3 sm:p-4" data-row>
        <label htmlFor={id("card")} className="block">
          <span className="mb-2 block text-sm font-medium text-muted-foreground">Card</span>
          {input("card", "w-full")}
        </label>
        <p className="mt-1 text-right text-sm tabular-nums">
          {errorOf("card") ? (
            <span className="text-xs text-destructive">{errorOf("card")}</span>
          ) : isExpression(value.card) ? (
            <span className="text-muted-foreground">= {formatRupees(totals.card)}</span>
          ) : (
            <span className="text-xs text-muted-foreground">Total card takings. Add slips with +, e.g. 1200+350.</span>
          )}
        </p>
      </section>

      {changeCash && (
        <section className="rounded-2xl border bg-card p-3 sm:p-4" data-row data-testid={`${idPrefix}-change-section`}>
          <label htmlFor={id("change")} className="block">
            <span className="mb-2 block text-sm font-medium text-muted-foreground">Change cash</span>
            {input("change", "w-full")}
          </label>
          <p className="mt-1 text-right text-sm tabular-nums">
            {errorOf("change") ? (
              <span className="text-xs text-destructive">{errorOf("change")}</span>
            ) : isExpression(value.change ?? "") ? (
              <span className="text-muted-foreground">= {formatRupees(totals.change)}</span>
            ) : null}
          </p>
          {totals.change > 0 && (
            <label className="mt-2 block">
              <span className="mb-1 block text-sm font-medium">Given to</span>
              {changeCash.receivers.length === 0 ? (
                <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning" data-testid={`${idPrefix}-change-nobody`}>
                  No one on the Evening shift today
                </p>
              ) : (
                <select
                  className={cn(
                    "h-11 w-full rounded-lg border bg-background px-3 text-base",
                    (errors.changeTo || !value.changeTo) && "border-warning",
                  )}
                  value={value.changeTo ?? ""}
                  disabled={disabled}
                  onChange={(e) => onChange({ ...value, changeTo: e.target.value })}
                  aria-label="Change cash given to"
                  data-testid={`${idPrefix}-change-to`}
                >
                  <option value="">Choose the Evening shift person…</option>
                  {changeCash.receivers.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fullName} · ID {r.username}
                      {r.shiftName ? ` · ${r.shiftName}` : ""}
                    </option>
                  ))}
                </select>
              )}
              {errors.changeTo && <span className="mt-1 block text-xs text-destructive">{errors.changeTo}</span>}
              <span className="mt-1 block text-xs text-muted-foreground">They will be asked to accept it.</span>
            </label>
          )}
        </section>
      )}

      {docked && active && (
        <DockedKeypad
          title={fieldLabel(active)}
          value={fieldText(value, active)}
          onKey={onKey}
          noDecimal={active.startsWith("n:")}
          canPrev={index > 0}
          canNext={index < FIELDS.length - 1}
          onPrev={() => focus(index - 1)}
          onNext={() => focus(index + 1)}
          onDone={() => {
            (document.activeElement as HTMLElement | null)?.blur();
            setActive(null);
          }}
        />
      )}
    </div>
  );
}
