"use client";

import type { CountShift } from "@/lib/count-shift";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  revealAboveKeypad,
  applyKey,
  DOCKED_KEYPAD_SPACE,
  DockedKeypad,
  ExpressionHint,
  useCoarsePointer,
  type KeypadKey,
} from "@/components/keypad";
import { AlertTriangle, Loader2, PencilLine, Save, X } from "lucide-react";
import { cn } from "cn";
import { editCounts } from "@/actions/stock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { usePractice } from "./practice-context";
import {
  available,
  formatQuantity,
  parseOptionalQuantity,
  parseQuantity,
  sameQuantity,
  stockReduction,
} from "@/lib/quantity";

export type EditRow = {
  productId: string;
  productName: string;
  unit: string;
  /** null when the day's opening was not counted (it is optional). */
  opening: number | null;
  adjustment: number;
  /** null until the closing count is submitted. */
  closing: number | null;
};

type Props = {
  sectionId: string;
  businessDate: string;
  /** Morning or evening shift closing. */
  shift: CountShift;
  version: string;
  withClosing: boolean;
  /** False when the day was closed without an opening count: only closing is edited. */
  withOpening: boolean;
  rows: EditRow[];
  /** What to show when not editing (closing form or summary). */
  children: ReactNode;
  /** Text of the call-to-action card shown above `children`. */
  prompt: string;
  buttonLabel: string;
};

/** Shows `children` with an "edit" call-to-action; switches to the edit form in place. */
export function EditableCounts({
  children,
  prompt,
  buttonLabel,
  ...form
}: Props) {
  const practice = usePractice();
  const draftKey = `edit:${practice ? "practice:" : ""}${form.sectionId}:${form.businessDate}:${form.shift}`;
  // Unsaved edits reopen the form after a reload, Back or a closed browser.
  const hasDraft = useHasDraft(draftKey);
  const [editing, setEditing] = useState(false);
  if (editing || hasDraft)
    return (
      <EditForm
        {...form}
        draftKey={draftKey}
        onDone={() => {
          clearDraft(draftKey);
          setEditing(false);
        }}
      />
    );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
        <p className="min-w-0 flex-1 text-sm">{prompt}</p>
        <Button variant="outline" size="lg" onClick={() => setEditing(true)}>
          <PencilLine /> {buttonLabel}
        </Button>
      </div>
      {children}
    </>
  );
}

const fmt = (n: number | null) => (n === null ? "" : String(n));

/** Edits not saved yet, with the version and figures they were made on (for merging). */
type EditDraft = {
  version: string;
  rows: EditRow[];
  opening: Record<string, string>;
  closing: Record<string, string>;
};

function EditForm({
  sectionId,
  businessDate,
  shift,
  version,
  withClosing,
  withOpening,
  rows,
  draftKey,
  onDone,
}: Omit<Props, "children" | "prompt" | "buttonLabel"> & {
  draftKey: string;
  onDone: () => void;
}) {
  const [restored] = useState(() => loadDraft<EditDraft>(draftKey));
  const [opening, setOpening] = useState(
    () =>
      restored?.opening ??
      Object.fromEntries(rows.map((r) => [r.productId, fmt(r.opening)])),
  );
  const [closing, setClosing] = useState(
    () =>
      restored?.closing ??
      Object.fromEntries(rows.map((r) => [r.productId, fmt(r.closing)])),
  );
  const practice = usePractice();
  const action = useAction(practice?.edit ?? editCounts);
  const coarse = useCoarsePointer();

  // Someone else saved edits on another phone while this form was open:
  // take their new values for every field not changed here, keep ours, and
  // continue from the new version (so only our own changes are saved).
  // A restored draft starts from the version it was made on, so newer saves are merged in below.
  const [base, setBase] = useState(() =>
    restored ? { version: restored.version, rows: restored.rows } : { version, rows },
  );
  const [merged, setMerged] = useState(false);
  if (version !== base.version) {
    const rebase = (
      mine: Record<string, string>,
      field: "opening" | "closing",
    ) =>
      Object.fromEntries(
        rows.map((r) => {
          const before = base.rows.find((b) => b.productId === r.productId);
          const untouched =
            before && (mine[r.productId] ?? "") === fmt(before[field]);
          return [
            r.productId,
            untouched || mine[r.productId] === undefined
              ? fmt(r[field])
              : mine[r.productId],
          ];
        }),
      );
    setOpening((mine) => rebase(mine, "opening"));
    setClosing((mine) => rebase(mine, "closing"));
    setBase({ version, rows });
    setMerged(true);
  }
  const [active, setActive] = useState<string | null>(null);
  // Field ids in tab order: opening (and closing) of each product.
  const fields = rows.flatMap((r) => [
    ...(withOpening ? [`o-${r.productId}`] : []),
    ...(withClosing ? [`c-${r.productId}`] : []),
  ]);
  const activeIndex = active ? fields.indexOf(active) : -1;
  const docked = coarse && activeIndex >= 0;

  const fieldValue = (key: string) =>
    (key.startsWith("o-") ? opening : closing)[key.slice(2)] ?? "";
  function setField(key: string, value: string) {
    const pid = key.slice(2);
    if (key.startsWith("o-")) {
      setOpening((s) => ({ ...s, [pid]: value }));
      clearError(key);
      clearError(`c-${pid}`);
    } else {
      setClosing((s) => ({ ...s, [pid]: value }));
      clearError(key);
    }
  }
  function focusField(index: number) {
    document
      .getElementById(`e${fields[index]}`)
      ?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (docked)
      revealAboveKeypad(document.getElementById(`e${active}`)?.closest("li"));
  }, [docked, active]);
  function onKey(key: KeypadKey) {
    if (active) setField(active, applyKey(fieldValue(active), key));
  }
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const errors = { ...action.fieldErrors, ...clientErrors };

  const parsed = useMemo(
    () =>
      rows.map((r) => {
        // Blank is allowed (not counted).
        const o = withOpening
          ? parseOptionalQuantity(opening[r.productId] ?? "")
          : null;
        const c = withClosing
          ? parseOptionalQuantity(closing[r.productId] ?? "")
          : null;
        const changed =
          (o !== null && o.ok && !sameQuantity(o.value, r.opening)) ||
          (c !== null && c.ok && !sameQuantity(c.value, r.closing)) ||
          (o !== null && !o.ok) ||
          (c !== null && !c.ok);
        return { row: r, o, c, changed };
      }),
    [rows, opening, closing, withClosing, withOpening],
  );
  const changedCount = parsed.filter((p) => p.changed).length;

  // Keep unsaved edits on this device; nothing changed means nothing to keep.
  useEffect(() => {
    if (changedCount === 0) clearDraft(draftKey);
    else
      saveDraft<EditDraft>(draftKey, {
        version: base.version,
        rows: base.rows,
        opening,
        closing,
      });
  }, [draftKey, changedCount, base, opening, closing]);

  function clearError(key: string) {
    if (!errors[key]) return;
    const drop = (e: Record<string, string>) => {
      const next = { ...e };
      delete next[key];
      return next;
    };
    setClientErrors(drop);
    action.setFieldErrors(drop);
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    for (const { row, o, c } of parsed) {
      if (o && !o.ok) next[`o-${row.productId}`] = o.error;
      if (c) {
        if (!c.ok) next[`c-${row.productId}`] = c.error;
        else if (
          o?.ok &&
          o.value !== null &&
          c.value !== null &&
          c.value > available(o.value, row.adjustment)
        ) {
          next[`c-${row.productId}`] =
            `Cannot exceed ${formatQuantity(available(o.value, row.adjustment))}`;
        }
      }
    }
    setClientErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      const el = document.getElementById(`e${first}`);
      el?.focus();
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      return false;
    }
    return true;
  }

  async function save() {
    if (!validate()) return;
    const total = (values: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(values).map(([k, v]) => {
          const p = parseQuantity(v);
          return [k, p.ok ? String(p.value) : v];
        }),
      );
    const ok = await action.run({
      businessDate,
      sectionId,
      shift,
      version,
      opening: withOpening ? total(opening) : {},
      ...(withClosing ? { closing: total(closing) } : {}),
    });
    if (ok) onDone();
  }

  return (
    <section className={cn("space-y-4", docked && DOCKED_KEYPAD_SPACE)}>
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">
          {withClosing
            ? withOpening
              ? "Edit counts"
              : "Edit closing stock"
            : "Edit opening stock"}
        </h2>
        <p className="text-sm text-muted-foreground">
          Change any quantity that was entered wrongly. Every edit is recorded
          with your name.
        </p>
        {merged && (
          <p
            className="rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-sm text-primary"
            role="status"
          >
            Someone saved changes on another phone. Their new values are shown;
            your own changes are kept.
          </p>
        )}
      </div>

      <ol className="space-y-2">
        {parsed.map(({ row, o, c, changed }, index) => {
          const oKey = `o-${row.productId}`;
          const cKey = `c-${row.productId}`;
          const error = errors[oKey] ?? errors[cKey];
          const reduction =
            c?.ok && o?.ok && c.value !== null && o.value !== null
              ? stockReduction(o.value, c.value, row.adjustment)
              : null;
          return (
            <li
              key={row.productId}
              className={cn(
                "rounded-xl border bg-card p-3",
                error
                  ? "border-destructive/60"
                  : changed && "border-primary/50",
              )}
            >
              <div className="flex items-start gap-3">
                <span className="w-6 shrink-0 pt-1 text-right text-xs text-muted-foreground tabular-nums">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium leading-snug">{row.productName}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.unit}
                    {row.adjustment !== 0 &&
                      ` · ${row.adjustment > 0 ? "+" : ""}${formatQuantity(row.adjustment)} adj.`}
                  </p>
                </div>
              </div>
              <div
                className={cn(
                  "mt-2 grid gap-2 pl-9",
                  withClosing && withOpening
                    ? "grid-cols-3"
                    : "grid-cols-1 sm:grid-cols-2",
                )}
              >
                {withOpening && (
                  <QuantityInput
                    id={`e${oKey}`}
                    label="Opening"
                    value={opening[row.productId] ?? ""}
                    invalid={Boolean(errors[oKey])}
                    coarse={coarse}
                    onFocus={() => setActive(oKey)}
                    onChange={(v) => setField(oKey, v)}
                  />
                )}
                {withClosing && (
                  <>
                    <QuantityInput
                      id={`e${cKey}`}
                      label="Closing"
                      value={closing[row.productId] ?? ""}
                      invalid={Boolean(errors[cKey])}
                      coarse={coarse}
                      onFocus={() => setActive(cKey)}
                      onChange={(v) => setField(cKey, v)}
                    />
                    {withOpening && (
                      <div className="flex flex-col">
                        <span className="text-xs text-muted-foreground">
                          Sale
                        </span>
                        <span
                          className={cn(
                            "mt-1 flex h-11 items-center justify-end rounded-md px-2 font-semibold tabular-nums",
                            reduction === null
                              ? "text-muted-foreground"
                              : "bg-primary/10 text-primary",
                          )}
                        >
                          {reduction === null ? "—" : formatQuantity(reduction)}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
              {error && (
                <p className="mt-1.5 flex items-center gap-1 pl-9 text-xs text-destructive">
                  <AlertTriangle className="size-3.5" /> {error}
                </p>
              )}
            </li>
          );
        })}
      </ol>

      {docked ? (
        <DockedKeypad
          title={`${rows.find((r) => r.productId === active!.slice(2))?.productName} · ${active!.startsWith("o-") ? "Opening" : "Closing"}`}
          value={fieldValue(active!)}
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
      ) : (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
            <p className="min-w-0 flex-1 text-sm text-muted-foreground">
              {changedCount === 0
                ? "No changes yet"
                : `${changedCount} product${changedCount === 1 ? "" : "s"} changed`}
            </p>
            <Button
              variant="outline"
              size="lg"
              className="h-12"
              disabled={action.pending}
              onClick={onDone}
            >
              <X /> Cancel
            </Button>
            <Button
              size="lg"
              className="h-12 px-5 text-base"
              disabled={action.pending || changedCount === 0}
              onClick={save}
            >
              {action.pending ? <Loader2 className="animate-spin" /> : <Save />}
              Save
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function QuantityInput({
  id,
  label,
  value,
  invalid,
  coarse,
  onFocus,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  invalid: boolean;
  coarse: boolean;
  onFocus: () => void;
  onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} className="flex flex-col">
      <span className="flex justify-between gap-1 text-xs text-muted-foreground">
        {label} <ExpressionHint value={value} />
      </span>
      <Input
        id={id}
        type="text"
        inputMode={coarse ? "none" : "decimal"}
        autoComplete="off"
        spellCheck={false}
        value={value}
        aria-invalid={invalid}
        className="mt-1 h-11 text-right text-base font-semibold tabular-nums"
        onFocus={onFocus}
        onChange={(e) =>
          onChange(e.target.value.replace(/[^0-9.+\-\u2212 ]/g, ""))
        }
      />
    </label>
  );
}
