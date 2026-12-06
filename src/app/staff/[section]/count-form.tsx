"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Loader2, Send } from "lucide-react";
import { cn } from "cn";
import { submitClosing, submitOpening } from "@/actions/stock";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/hooks/use-action";
import { STAFF_NAME_MAX } from "@/lib/constants";
import { available, formatQuantity, parseQuantity, stockReduction } from "@/lib/quantity";

export type CountRow = {
  productId: string;
  productName: string;
  unit: string;
  /** Closing mode only. */
  opening?: number;
  adjustment?: number;
};

type Props = {
  mode: "opening" | "closing";
  sectionSlug: string;
  businessDate: string;
  rows: CountRow[];
};

type Draft = { staffName: string; values: Record<string, string> };

const subscribeNoop = () => () => {};

function without(errors: Record<string, string>, key: string): Record<string, string> {
  if (!(key in errors)) return errors;
  const next = { ...errors };
  delete next[key];
  return next;
}

/**
 * Renders the form after hydration with any locally saved draft, so an
 * interrupted count (phone locked, page reloaded) is not lost.
 */
export function CountForm(props: Props) {
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  return <CountFormInner key={hydrated ? "client" : "server"} restore={hydrated} {...props} />;
}

function CountFormInner({ mode, sectionSlug, businessDate, rows, restore }: Props & { restore: boolean }) {
  const draftKey = `kgc:draft:${sectionSlug}:${businessDate}:${mode}`;
  const [draft, setDraft] = useState<Draft>(() => {
    if (restore) {
      try {
        const saved = JSON.parse(localStorage.getItem(draftKey) ?? "null") as Draft | null;
        if (saved && typeof saved.staffName === "string" && saved.values) return saved;
      } catch {
        /* ignore corrupt drafts */
      }
    }
    return { staffName: "", values: {} };
  });
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const action = useAction(mode === "opening" ? submitOpening : submitClosing);
  const errors = { ...action.fieldErrors, ...clientErrors };

  useEffect(() => {
    try {
      localStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      /* storage full or disabled: drafts are best-effort */
    }
  }, [draftKey, draft]);

  const parsed = useMemo(
    () => new Map(rows.map((r) => [r.productId, parseQuantity(draft.values[r.productId] ?? "")])),
    [rows, draft.values],
  );
  const entered = rows.filter((r) => (draft.values[r.productId] ?? "").trim() !== "").length;
  const percent = rows.length ? Math.round((entered / rows.length) * 100) : 0;

  function setValue(productId: string, value: string) {
    setDraft((d) => ({ ...d, values: { ...d.values, [productId]: value } }));
    if (errors[productId]) {
      setClientErrors((e) => without(e, productId));
      action.setFieldErrors((e) => without(e, productId));
    }
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!draft.staffName.trim()) next.staffName = "Please enter your name";
    for (const row of rows) {
      const p = parsed.get(row.productId)!;
      if (!p.ok) next[row.productId] = p.error;
      else if (mode === "closing") {
        const max = available(row.opening ?? 0, row.adjustment ?? 0);
        if (p.value > max) next[row.productId] = `Cannot exceed ${formatQuantity(max)}`;
      }
    }
    setClientErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      const target = first === "staffName" ? document.getElementById("staffName") : document.getElementById(`q-${first}`);
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
      return false;
    }
    return true;
  }

  async function submit() {
    const ok = await action.run({ businessDate, staffName: draft.staffName, quantities: draft.values });
    setConfirming(false);
    if (ok) {
      try {
        localStorage.removeItem(draftKey);
      } catch {}
    }
  }

  const title = mode === "opening" ? "Opening stock" : "Closing stock";

  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">
          {mode === "opening"
            ? "Count every product at the start of the day. Zero is allowed."
            : "Count what is left. Sale / stock reduction is calculated automatically."}
        </p>
      </div>

      <div className="rounded-2xl border bg-card p-4">
        <Label htmlFor="staffName" className="text-sm">
          {mode === "opening" ? "Opening counted by" : "Closing counted by"}
        </Label>
        <Input
          id="staffName"
          value={draft.staffName}
          maxLength={STAFF_NAME_MAX}
          autoComplete="name"
          autoCapitalize="words"
          placeholder="Your full name"
          enterKeyHint="next"
          className="mt-2 h-12 text-base"
          aria-invalid={Boolean(errors.staffName)}
          onChange={(e) => {
            setDraft((d) => ({ ...d, staffName: e.target.value }));
            setClientErrors((e) => without(e, "staffName"));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              inputs.current[0]?.focus();
            }
          }}
        />
        {errors.staffName && <p className="mt-1.5 text-xs text-destructive">{errors.staffName}</p>}
      </div>

      <ol className="space-y-2">
        {rows.map((row, index) => {
          const value = draft.values[row.productId] ?? "";
          const p = parsed.get(row.productId)!;
          const error = errors[row.productId];
          const hasAdj = (row.adjustment ?? 0) !== 0;
          const max = available(row.opening ?? 0, row.adjustment ?? 0);
          const reduction = mode === "closing" && p.ok ? stockReduction(row.opening ?? 0, p.value, row.adjustment ?? 0) : null;
          return (
            <li
              key={row.productId}
              className={cn(
                "rounded-xl border bg-card p-3 transition-colors",
                error ? "border-destructive/60" : value.trim() !== "" && "border-success/25",
              )}
            >
              <div className="flex items-center gap-3">
                <span className="w-6 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{index + 1}</span>
                <label htmlFor={`q-${row.productId}`} className="min-w-0 flex-1">
                  <span className="block font-medium leading-snug">{row.productName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {row.unit}
                    {mode === "closing" && (
                      <>
                        {" · "}Opening {formatQuantity(row.opening)}
                        {hasAdj && ` (${row.adjustment! > 0 ? "+" : ""}${formatQuantity(row.adjustment)} adj. = ${formatQuantity(max)})`}
                      </>
                    )}
                  </span>
                </label>
                <Input
                  id={`q-${row.productId}`}
                  ref={(el) => {
                    inputs.current[index] = el;
                  }}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={mode === "closing" ? max : undefined}
                  step="any"
                  enterKeyHint={index === rows.length - 1 ? "done" : "next"}
                  value={value}
                  placeholder="0"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? `e-${row.productId}` : undefined}
                  className="h-12 w-28 shrink-0 text-right text-lg font-semibold tabular-nums sm:w-32"
                  onChange={(e) => setValue(row.productId, e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      inputs.current[index + 1]?.focus();
                    }
                  }}
                />
              </div>
              {mode === "closing" && (
                <div className="mt-2 flex items-center justify-end gap-2 pl-9 text-sm">
                  <span className="text-muted-foreground">Sale / reduction</span>
                  <span
                    className={cn(
                      "min-w-16 rounded-md px-2 py-0.5 text-right font-semibold tabular-nums",
                      reduction === null ? "text-muted-foreground" : reduction < 0 ? "bg-destructive/15 text-destructive" : "bg-primary/10 text-primary",
                    )}
                  >
                    {reduction === null ? "—" : formatQuantity(reduction)}
                  </span>
                </div>
              )}
              {error && (
                <p id={`e-${row.productId}`} className="mt-1.5 flex items-center gap-1 pl-9 text-xs text-destructive">
                  <AlertTriangle className="size-3.5" /> {error}
                </p>
              )}
            </li>
          );
        })}
      </ol>

      {/* Sticky submit bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>
                {entered} of {rows.length} counted
              </span>
              <span>{percent}%</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
            </div>
          </div>
          <Button size="lg" className="h-12 px-5 text-base" disabled={action.pending} onClick={() => validate() && setConfirming(true)}>
            {action.pending ? <Loader2 className="animate-spin" /> : <Send />}
            Submit
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Submit ${title.toLowerCase()}?`}
        description="After submitting, the count is locked. Only the administrator can correct it."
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
          <dd className="text-right font-medium">{businessDate.split("-").reverse().join("-")}</dd>
        </dl>
      </ConfirmDialog>
    </section>
  );
}
