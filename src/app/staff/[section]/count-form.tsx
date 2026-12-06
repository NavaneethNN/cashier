"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AlertTriangle, ListOrdered, Loader2, Send, Sheet } from "lucide-react";
import { cn } from "cn";
import { submitClosing, submitOpening } from "@/actions/stock";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  applyKey,
  DOCKED_KEYPAD_SPACE,
  DockedKeypad,
  ExpressionHint,
  revealAboveKeypad,
  useCoarsePointer,
  type KeypadKey,
} from "@/components/keypad";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/hooks/use-action";
import { STAFF_NAME_MAX } from "@/lib/constants";
import { applyCountOrder } from "@/lib/count-order";
import {
  available,
  formatQuantity,
  parseQuantity,
  stockReduction,
} from "@/lib/quantity";
import { AutoCount } from "./auto-count";
import { useLive } from "./live-provider";
import { OrderDialog } from "./order-dialog";

export type CountMode = "opening" | "closing";

export type CountRow = {
  productId: string;
  productName: string;
  unit: string;
  /** Closing mode only. */
  opening?: number;
  adjustment?: number;
};

type Props = {
  mode: CountMode;
  sectionSlug: string;
  businessDate: string;
  /** Rows in the admin's order (used by manual mode). */
  rows: CountRow[];
  /** The section's custom one-by-one order (product ids). */
  countOrder: string[];
};

type EntryStyle = "auto" | "manual";
/** Per-device state; the counts themselves are shared live (see LiveProvider). */
type Draft = {
  staffName: string;
  cursor?: string | null;
};

const STYLE_KEY = "kgc:count-style";
const subscribeNoop = () => () => {};

function without(
  errors: Record<string, string>,
  key: string,
): Record<string, string> {
  if (!(key in errors)) return errors;
  const next = { ...errors };
  delete next[key];
  return next;
}

/** Validation shared by both modes; `null` means the value is acceptable. */
function rowError(
  mode: CountMode,
  row: CountRow,
  value: string,
): string | null {
  const p = parseQuantity(value);
  if (!p.ok) return p.error;
  if (mode === "closing") {
    const max = available(row.opening ?? 0, row.adjustment ?? 0);
    if (p.value > max) return `Cannot exceed ${formatQuantity(max)}`;
  }
  return null;
}

/**
 * Renders the form after hydration with any locally saved draft, so an
 * interrupted count (phone locked, page reloaded) is not lost.
 */
export function CountForm(props: Props) {
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  return (
    <CountFormInner
      key={hydrated ? "client" : "server"}
      restore={hydrated}
      {...props}
    />
  );
}

function CountFormInner({
  mode,
  sectionSlug,
  businessDate,
  rows,
  countOrder,
  restore,
}: Props & { restore: boolean }) {
  const live = useLive();
  const values = live.values;
  const draftKey = `kgc:me:${sectionSlug}:${businessDate}:${mode}`;
  const nameKey = `kgc:staff-name:${sectionSlug}`;
  const [draft, setDraft] = useState<Draft>(() => {
    if (restore) {
      try {
        const saved = JSON.parse(
          localStorage.getItem(draftKey) ?? "null",
        ) as Draft | null;
        if (saved && typeof saved.staffName === "string") return saved;
        return { staffName: localStorage.getItem(nameKey) ?? "", cursor: null };
      } catch {
        /* ignore corrupt drafts */
      }
    }
    return { staffName: "", cursor: null };
  });
  const [style, setStyle] = useState<EntryStyle>(() => {
    if (!restore) return "auto";
    try {
      return localStorage.getItem(STYLE_KEY) === "manual" ? "manual" : "auto";
    } catch {
      return "auto";
    }
  });
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const action = useAction(mode === "opening" ? submitOpening : submitClosing);
  const errors = { ...action.fieldErrors, ...clientErrors };

  const autoRows = useMemo(
    () => applyCountOrder(rows, countOrder),
    [rows, countOrder],
  );

  const { setStaffName } = live;
  useEffect(() => {
    setStaffName(draft.staffName);
    try {
      localStorage.setItem(draftKey, JSON.stringify(draft));
      if (draft.staffName.trim())
        localStorage.setItem(nameKey, draft.staffName.trim());
    } catch {
      /* storage full or disabled: best-effort */
    }
  }, [draftKey, nameKey, draft, setStaffName]);

  function chooseStyle(next: EntryStyle) {
    setStyle(next);
    try {
      localStorage.setItem(STYLE_KEY, next);
    } catch {}
  }

  const entered = rows.filter(
    (r) => (values[r.productId] ?? "").trim() !== "",
  ).length;
  const percent = rows.length ? Math.round((entered / rows.length) * 100) : 0;

  function setValue(productId: string, value: string) {
    live.setValue(productId, value);
    if (errors[productId]) {
      setClientErrors((e) => without(e, productId));
      action.setFieldErrors((e) => without(e, productId));
    }
  }

  function ensureName(): boolean {
    if (draft.staffName.trim()) return true;
    setClientErrors((e) => ({ ...e, staffName: "Please enter your name" }));
    const el = document.getElementById("staffName");
    el?.focus();
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    return false;
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!draft.staffName.trim()) next.staffName = "Please enter your name";
    for (const row of rows) {
      const error = rowError(mode, row, values[row.productId] ?? "");
      if (error) next[row.productId] = error;
    }
    setClientErrors(next);
    const first = Object.keys(next)[0];
    if (!first) return true;
    if (first === "staffName" || style === "manual") {
      const target = document.getElementById(
        first === "staffName" ? "staffName" : `q-${first}`,
      );
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    return false;
  }

  async function submit() {
    // Send evaluated totals, so what is stored matches what was shown.
    const quantities = Object.fromEntries(
      rows.map((r) => {
        const raw = values[r.productId] ?? "";
        const p = parseQuantity(raw);
        return [r.productId, p.ok ? String(p.value) : raw];
      }),
    );
    const ok = await action.run({
      businessDate,
      staffName: draft.staffName,
      quantities,
    });
    setConfirming(false);
    if (ok) {
      try {
        localStorage.removeItem(draftKey);
      } catch {}
    } else {
      live.commit();
    }
  }

  const title = mode === "opening" ? "Opening stock" : "Closing stock";

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">
            {mode === "opening"
              ? "Count every product. Zero is allowed."
              : "Count what is left. Sale is calculated automatically."}
          </p>
        </div>
        <div
          className="grid w-full grid-cols-2 rounded-xl border bg-muted/40 p-1 sm:w-auto"
          role="radiogroup"
          aria-label="Counting mode"
        >
          {(
            [
              ["auto", "Automatic", ListOrdered],
              ["manual", "Manual", Sheet],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={style === value}
              onClick={() => chooseStyle(value)}
              className={cn(
                "flex h-10 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-medium transition-colors",
                style === value
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-4">
        <Label htmlFor="staffName" className="text-sm">
          Your name
        </Label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Saved with every product you count. Others on this section see your
          counts live.
        </p>
        <Input
          id="staffName"
          value={draft.staffName}
          maxLength={STAFF_NAME_MAX}
          autoComplete="name"
          autoCapitalize="words"
          placeholder="Your full name"
          enterKeyHint="done"
          className="mt-2 h-12 text-base"
          aria-invalid={Boolean(errors.staffName)}
          onChange={(e) => {
            setDraft((d) => ({ ...d, staffName: e.target.value }));
            setClientErrors((e) => without(e, "staffName"));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
        {errors.staffName && (
          <p className="mt-1.5 text-xs text-destructive">{errors.staffName}</p>
        )}
      </div>

      {style === "auto" ? (
        <AutoCount
          mode={mode}
          rows={autoRows}
          values={values}
          setValue={setValue}
          errorOf={(row, value) => rowError(mode, row, value)}
          serverErrors={action.fieldErrors}
          cursor={draft.cursor ?? autoRows[0]?.productId ?? null}
          setCursor={(productId) =>
            setDraft((d) => ({ ...d, cursor: productId }))
          }
          isCustomOrder={countOrder.length > 0}
          onCustomize={() => setOrdering(true)}
          ensureName={ensureName}
          onSubmit={() => validate() && setConfirming(true)}
        />
      ) : (
        <ManualSheet
          mode={mode}
          rows={rows}
          values={values}
          setValue={setValue}
          errors={errors}
          entered={entered}
          percent={percent}
          pending={action.pending}
          onSubmit={() => validate() && setConfirming(true)}
        />
      )}

      {style === "auto" && entered > 0 && (
        <p className="text-center text-xs text-muted-foreground">
          Prefer a list? Switch to{" "}
          <button
            type="button"
            className="underline"
            onClick={() => chooseStyle("manual")}
          >
            Manual
          </button>{" "}
          — your counts are kept.
        </p>
      )}

      <OrderDialog
        open={ordering}
        onOpenChange={setOrdering}
        items={autoRows}
        isCustom={countOrder.length > 0}
      />

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Submit ${title.toLowerCase()}?`}
        description="You can still edit it until the administrator closes today's stock."
        confirmLabel={`Submit ${mode}`}
        pending={action.pending}
        onConfirm={submit}
      >
        <dl className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <dt className="text-muted-foreground">Counted by</dt>
          <dd className="text-right font-medium">{draft.staffName.trim()}</dd>
          <dt className="text-muted-foreground">Products</dt>
          <dd className="text-right font-medium">{rows.length}</dd>
          <dt className="text-muted-foreground">Business date</dt>
          <dd className="text-right font-medium">
            {businessDate.split("-").reverse().join("-")}
          </dd>
        </dl>
      </ConfirmDialog>
    </section>
  );
}

/**
 * Manual mode: a compact, spreadsheet-like list. On touch devices a keypad
 * docks at the bottom while a cell is active (Prev / Next walk the column);
 * on a computer, Enter / ↑ / ↓ move between cells like a spreadsheet.
 */
function ManualSheet({
  mode,
  rows,
  values,
  setValue,
  errors,
  entered,
  percent,
  pending,
  onSubmit,
}: {
  mode: CountMode;
  rows: CountRow[];
  values: Record<string, string>;
  setValue: (productId: string, value: string) => void;
  errors: Record<string, string>;
  entered: number;
  percent: number;
  pending: boolean;
  onSubmit: () => void;
}) {
  const coarse = useCoarsePointer();
  const live = useLive();
  const [active, setActive] = useState<number | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const docked = coarse && active !== null;

  function focusRow(index: number) {
    live.commit();
    const el = inputs.current[index];
    if (!el) return;
    el.focus({ preventScroll: true });
    if (!coarse)
      el.closest("tr")?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
  }

  useEffect(() => {
    if (docked) revealAboveKeypad(inputs.current[active]?.closest("tr"));
  }, [docked, active]);

  function onKey(key: KeypadKey) {
    if (active === null) return;
    const row = rows[active];
    setValue(row.productId, applyKey(values[row.productId] ?? "", key));
  }

  return (
    <div className={cn(docked && DOCKED_KEYPAD_SPACE)}>
      <div className="overflow-hidden rounded-2xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="w-8 py-2 pl-2 text-right font-medium">#</th>
              <th className="px-2 py-2 text-left font-medium">Product</th>
              {mode === "closing" && (
                <th className="px-2 py-2 text-right font-medium">Open</th>
              )}
              <th className="w-32 px-2 py-2 text-right font-medium">
                {mode === "opening" ? "Opening" : "Closing"}
              </th>
              {mode === "closing" && (
                <th className="w-14 py-2 pr-3 text-right font-medium">Sale</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row, index) => {
              const value = values[row.productId] ?? "";
              const error =
                value.trim() === ""
                  ? errors[row.productId]
                  : (rowError(mode, row, value) ?? errors[row.productId]);
              const p = parseQuantity(value);
              const max = available(row.opening ?? 0, row.adjustment ?? 0);
              const reduction =
                mode === "closing" && p.ok
                  ? stockReduction(
                      row.opening ?? 0,
                      p.value,
                      row.adjustment ?? 0,
                    )
                  : null;
              return (
                <tr
                  key={row.productId}
                  className={cn(active === index && "bg-primary/5")}
                >
                  <td className="py-1.5 pl-2 text-right align-top text-xs text-muted-foreground tabular-nums">
                    <span className="inline-block pt-2.5">{index + 1}</span>
                  </td>
                  <td className="px-2 py-1.5 align-top">
                    <label
                      htmlFor={`q-${row.productId}`}
                      className="block pt-1.5"
                    >
                      <span className="block leading-snug font-medium">
                        {row.productName}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {row.unit}
                      </span>
                      <WhoCounted productId={row.productId} />
                    </label>
                    {error && (
                      <span
                        id={`e-${row.productId}`}
                        className="mt-0.5 flex items-center gap-1 text-xs text-destructive"
                      >
                        <AlertTriangle className="size-3.5 shrink-0" /> {error}
                      </span>
                    )}
                  </td>
                  {mode === "closing" && (
                    <td className="px-2 py-1.5 text-right align-top tabular-nums">
                      <span className="inline-block pt-2.5">
                        {formatQuantity(max)}
                      </span>
                    </td>
                  )}
                  <td className="px-2 py-1.5 align-top">
                    <Input
                      id={`q-${row.productId}`}
                      ref={(el) => {
                        inputs.current[index] = el;
                      }}
                      type="text"
                      inputMode={coarse ? "none" : "decimal"}
                      autoComplete="off"
                      spellCheck={false}
                      enterKeyHint={index === rows.length - 1 ? "done" : "next"}
                      value={value}
                      placeholder="0"
                      aria-invalid={Boolean(error)}
                      aria-describedby={
                        error ? `e-${row.productId}` : undefined
                      }
                      className="h-11 text-right text-base font-semibold tabular-nums"
                      onFocus={() => {
                        setActive(index);
                        live.setFocus(row.productId);
                      }}
                      onBlur={() => {
                        live.setFocus(null);
                        live.commit();
                      }}
                      onChange={(e) =>
                        setValue(
                          row.productId,
                          e.target.value.replace(/[^0-9.+\-− ]/g, ""),
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === "ArrowDown") {
                          e.preventDefault();
                          if (e.key === "Enter" && e.shiftKey)
                            focusRow(index - 1);
                          else if (index + 1 < rows.length) focusRow(index + 1);
                          else e.currentTarget.blur();
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          focusRow(index - 1);
                        }
                      }}
                    />
                    <span className="mt-0.5 block text-right text-xs">
                      <ExpressionHint value={value} />
                    </span>
                  </td>
                  {mode === "closing" && (
                    <td
                      className={cn(
                        "py-1.5 pr-3 text-right align-top font-semibold tabular-nums",
                        reduction === null
                          ? "text-muted-foreground"
                          : "text-primary",
                      )}
                    >
                      <span className="inline-block pt-2.5">
                        {reduction === null ? "—" : formatQuantity(reduction)}
                      </span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {docked ? (
        <DockedKeypad
          title={
            <>
              <span className="text-muted-foreground tabular-nums">
                {active + 1}.
              </span>{" "}
              {rows[active].productName}
            </>
          }
          value={values[rows[active].productId] ?? ""}
          onKey={onKey}
          canPrev={active > 0}
          canNext={active < rows.length - 1}
          onPrev={() => focusRow(active - 1)}
          onNext={() => focusRow(active + 1)}
          onDone={() => {
            inputs.current[active]?.blur();
            setActive(null);
            live.setFocus(null);
            live.commit();
          }}
        />
      ) : (
        <SubmitBar
          entered={entered}
          total={rows.length}
          percent={percent}
          pending={pending}
          onSubmit={onSubmit}
        />
      )}
    </div>
  );
}

function SubmitBar({
  entered,
  total,
  percent,
  pending,
  onSubmit,
}: {
  entered: number;
  total: number;
  percent: number;
  pending: boolean;
  onSubmit: () => void;
}) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>
              {entered} of {total} counted
            </span>
            <span>{percent}%</span>
          </div>
          <div
            className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
        <Button
          size="lg"
          className="h-12 px-5 text-base"
          disabled={pending}
          onClick={onSubmit}
        >
          {pending ? <Loader2 className="animate-spin" /> : <Send />}
          Submit
        </Button>
      </div>
    </div>
  );
}

/** "by Asha" / "Ravi is counting…" under a product, from the live shared state. */
export function WhoCounted({
  productId,
  className,
}: {
  productId: string;
  className?: string;
}) {
  const { meta } = useLive();
  const { countedBy, claimedBy } = meta(productId);
  if (claimedBy) {
    return (
      <span
        className={cn(
          "mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-warning",
          className,
        )}
      >
        <span className="size-1.5 animate-pulse rounded-full bg-warning" />{" "}
        {claimedBy} is counting…
      </span>
    );
  }
  if (!countedBy) return null;
  return (
    <span className={cn("block text-xs text-muted-foreground", className)}>
      by {countedBy}
    </span>
  );
}
