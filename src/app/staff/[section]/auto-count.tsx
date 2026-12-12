"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Play,
  SkipForward,
  X,
} from "lucide-react";
import { cn } from "cn";
import {
  applyKey,
  ExpressionHint,
  Keypad,
  useCoarsePointer,
} from "@/components/keypad";
import { Button } from "@/components/ui/button";
import {
  available,
  formatQuantity,
  parseQuantity,
  stockReduction,
} from "@/lib/quantity";
import { WhoCounted, type CountMode, type CountRow } from "./count-form";
import { useLive } from "./live-provider";

export type AutoView = "count" | "review";

type Props = {
  mode: CountMode;
  rows: CountRow[];
  values: Record<string, string>;
  setValue: (productId: string, value: string) => void;
  errorOf: (row: CountRow, value: string) => string | null;
  serverErrors: Record<string, string>;
  cursor: string | null;
  setCursor: (productId: string) => void;
  /** The full-screen view that is open (kept in the device draft, so a reload returns to it). */
  open: AutoView | null;
  setOpen: (view: AutoView | null) => void;
  isCustomOrder: boolean;
  onCustomize: () => void;
  onSubmit: () => void;
};

/**
 * Automatic mode: products pop up one at a time in a full-screen view with a
 * built-in keypad, so the phone keyboard never hides anything.
 */
export function AutoCount(props: Props) {
  const { rows, values, isCustomOrder, onCustomize, onSubmit, open, setOpen } =
    props;
  const entered = rows.filter(
    (r) => (values[r.productId] ?? "").trim() !== "",
  ).length;
  const allDone = entered === rows.length;
  const started = entered > 0;

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const { meta } = useLive();

  function start(view: AutoView) {
    if (view === "count") {
      // Begin where nobody has counted yet (others may be counting too).
      const free = rows.find(
        (r) =>
          (values[r.productId] ?? "").trim() === "" &&
          !meta(r.productId).claimedBy,
      );
      if (free) props.setCursor(free.productId);
    }
    setOpen(view);
  }

  return (
    <>
      <div className="rounded-2xl border bg-card p-5 text-center">
        <p className="text-lg font-semibold">
          {started
            ? `${entered} of ${rows.length} counted`
            : "Count one product at a time"}
        </p>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
          {allDone
            ? "Everything is counted. Review the list and submit."
            : started
              ? `Continue with the products not counted yet, or review and submit: products this section doesn't have can stay blank.`
              : `${rows.length} products will pop up one by one. Type sums like 10+2 — they are added up for you.`}
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
          {allDone ? (
            <Button
              size="lg"
              className="h-14 text-base sm:px-8"
              onClick={() => start("review")}
            >
              <ListChecks /> Review &amp; submit
            </Button>
          ) : (
            <>
              <Button
                size="lg"
                className="h-14 text-base sm:px-8"
                onClick={() => start("count")}
              >
                <Play /> {started ? "Continue counting" : "Start counting"}
              </Button>
              {started && (
                // Products this section does not have can stay blank.
                <Button
                  size="lg"
                  variant="outline"
                  className="h-14 text-base sm:px-8"
                  onClick={() => start("review")}
                >
                  <ListChecks /> Review &amp; submit
                </Button>
              )}
            </>
          )}
          <Button
            size="lg"
            variant="outline"
            className="h-14 text-base"
            onClick={onCustomize}
          >
            <ArrowDownUp /> Change order
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {isCustomOrder
            ? "Using your section's custom order."
            : "Using the admin's product order."}
        </p>
      </div>

      {open && (
        <Overlay
          {...props}
          view={open}
          setView={setOpen}
          onClose={() => setOpen(null)}
          onSubmit={() => {
            onSubmit();
          }}
        />
      )}
    </>
  );
}

function Overlay({
  mode,
  rows,
  values,
  setValue,
  errorOf,
  serverErrors,
  cursor,
  setCursor,
  view,
  setView,
  onClose,
  onSubmit,
}: Props & {
  view: "count" | "review";
  setView: (v: "count" | "review") => void;
  onClose: () => void;
}) {
  const coarse = useCoarsePointer();
  const live = useLive();
  const index = Math.max(
    0,
    rows.findIndex((r) => r.productId === cursor),
  );
  const row = rows[index];
  const value = values[row.productId] ?? "";
  const [hint, setHint] = useState<string | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);
  // "auto": reached by Start / Next / Skip; "chosen": by Previous or from the list.
  const [arrival, setArrival] = useState<"auto" | "chosen">("auto");
  const [typedFor, setTypedFor] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const entered = rows.filter(
    (r) => (values[r.productId] ?? "").trim() !== "",
  ).length;
  const percent = rows.length ? Math.round((entered / rows.length) * 100) : 0;

  const error = value.trim() === "" ? null : errorOf(row, value);
  const shownError = hint ?? error ?? serverErrors[row.productId] ?? null;

  useEffect(() => {
    if (view === "count" && !coarse)
      input.current?.focus({ preventScroll: true });
  }, [view, index, coarse]);

  // Tell other devices which product this person is counting, so they skip it.
  const { claim, setFocus, commit } = live;
  const current = view === "count" ? row.productId : null;
  useEffect(() => {
    claim(current);
    setFocus(current);
  }, [current, claim, setFocus]);
  useEffect(
    () => () => {
      claim(null);
      setFocus(null);
      commit();
    },
    [claim, setFocus, commit],
  );
  const { claimedBy, countedBy } = live.meta(row.productId);

  // Landed (via Next/Skip) on a product someone else is counting, or that
  // someone else has just counted, before typing anything here: move on
  // instead of counting it twice.
  const typedHere = typedFor === row.productId;
  const takenBy =
    view === "count" && arrival === "auto" && !typedHere
      ? value.trim() === ""
        ? claimedBy
        : countedBy
      : null;
  const blocked = Boolean(takenBy);
  useEffect(() => {
    if (!blocked) return;
    // A brief pause shows the "X is counting this" notice before moving on.
    const timer = setTimeout(() => {
      toast.info(
        `${takenBy} ${value.trim() === "" ? "is counting" : "counted"} ${row.productName} — moved to the next product.`,
      );
      setDirection(1);
      const to = nextFree(index);
      if (to >= rows.length) setView("review");
      else setCursor(rows[to].productId);
    }, 700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked]);

  /** Next product after `from` that nobody has counted or is counting. */
  function nextFree(from: number): number {
    for (let i = from + 1; i < rows.length; i++) {
      const id = rows[i].productId;
      if ((values[id] ?? "").trim() === "" && !live.meta(id).claimedBy)
        return i;
    }
    return rows.length;
  }

  function go(to: number, dir: 1 | -1) {
    setHint(null);
    setDirection(dir);
    setArrival(dir === 1 ? "auto" : "chosen");
    if (to >= rows.length) {
      setView("review");
      return;
    }
    if (to < 0) return;
    setCursor(rows[to].productId);
  }

  function next() {
    if (value.trim() === "") {
      setHint("Enter the count, or tap Skip to leave it blank (not counted).");
      return;
    }
    if (error) return;
    // Store the evaluated total so the review shows clean numbers.
    const parsed = parseQuantity(value);
    if (parsed.ok && value !== String(parsed.value))
      setValue(row.productId, String(parsed.value));
    live.commit();
    go(nextFree(index), 1);
  }

  const skip = () => {
    live.commit();
    go(nextFree(index), 1);
  };
  const prev = () => go(index - 1, -1);

  function onKey(key: Parameters<typeof applyKey>[1]) {
    setHint(null);
    setTypedFor(row.productId);
    setValue(row.productId, applyKey(value, key));
  }

  const max = available(row.opening ?? 0, row.adjustment ?? 0);
  const parsed = parseQuantity(value);
  const reduction =
    mode === "closing" && row.opening != null && parsed.ok
      ? stockReduction(row.opening, parsed.value, row.adjustment ?? 0)
      : null;
  const isLast = index === rows.length - 1;

  return (
    <div
      className="fixed inset-0 z-40 flex h-dvh flex-col bg-background"
      role="dialog"
      aria-modal="true"
      aria-label="Count products one by one"
    >
      {/* Top bar */}
      <div className="shrink-0 border-b pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-xl items-center gap-2 px-3 py-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close"
            onClick={onClose}
          >
            <X />
          </Button>
          <div className="min-w-0 flex-1">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>
                {view === "count"
                  ? `Product ${index + 1} of ${rows.length}`
                  : "Review"}{" "}
                · {mode === "opening" ? "Opening" : "Closing"}
              </span>
              <span>
                {entered}/{rows.length}
              </span>
            </div>
            <div
              className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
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
          {view === "count" ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Show all products"
              onClick={() => setView("review")}
            >
              <ListChecks />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Back to counting"
              onClick={() => setView("count")}
            >
              <ChevronLeft />
            </Button>
          )}
        </div>
      </div>

      {view === "count" ? (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div
              key={row.productId}
              className={cn(
                "mx-auto flex min-h-full max-w-xl flex-col justify-center gap-4 px-4 py-4 animate-in fade-in duration-200",
                direction === 1
                  ? "slide-in-from-right-6"
                  : "slide-in-from-left-6",
              )}
            >
              <div className="text-center">
                <p className="text-sm text-muted-foreground tabular-nums">
                  #{index + 1}
                </p>
                <h2 className="mt-1 text-3xl leading-tight font-bold tracking-tight text-balance break-words sm:text-4xl">
                  {row.productName}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {row.unit}
                  {mode === "closing" && row.opening != null && (
                    <>
                      {" · "}Opening{" "}
                      <span className="font-medium text-foreground">
                        {formatQuantity(row.opening)}
                      </span>
                      {(row.adjustment ?? 0) !== 0 &&
                        ` (${row.adjustment! > 0 ? "+" : ""}${formatQuantity(row.adjustment)} adj. = ${formatQuantity(max)})`}
                    </>
                  )}
                </p>
                {claimedBy ? (
                  <p className="mx-auto mt-3 w-fit rounded-full border border-warning/30 bg-warning/10 px-3 py-1 text-sm font-medium text-warning">
                    {claimedBy} is counting this right now — tap Skip
                  </p>
                ) : (
                  countedBy &&
                  value.trim() !== "" && (
                    <p className="mt-2 text-sm text-muted-foreground">
                      Counted by{" "}
                      <span className="font-medium text-foreground">
                        {countedBy}
                      </span>
                    </p>
                  )
                )}
              </div>

              <div>
                <label htmlFor="auto-qty" className="sr-only">
                  {mode === "opening" ? "Opening" : "Closing"} count for{" "}
                  {row.productName}
                </label>
                <input
                  ref={input}
                  id="auto-qty"
                  type="text"
                  inputMode={coarse ? "none" : "decimal"}
                  autoComplete="off"
                  spellCheck={false}
                  value={value}
                  placeholder="0"
                  aria-invalid={Boolean(shownError)}
                  onChange={(e) => {
                    setHint(null);
                    setTypedFor(row.productId);
                    setValue(
                      row.productId,
                      e.target.value.replace(/[^0-9.+\-− ]/g, ""),
                    );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (e.shiftKey) prev();
                      else next();
                    } else if (e.key === "Escape") onClose();
                  }}
                  className={cn(
                    "h-20 w-full rounded-2xl border-2 bg-card px-4 text-center text-4xl font-bold tabular-nums caret-primary outline-none transition-colors",
                    shownError
                      ? "border-destructive"
                      : "border-primary/50 focus:border-primary",
                  )}
                />
                <div className="mt-2 flex min-h-6 items-center justify-center gap-3 text-base">
                  <ExpressionHint
                    value={value}
                    className="text-lg font-semibold"
                  />
                  {reduction !== null && !error && (
                    <span className="rounded-md bg-primary/10 px-2 py-0.5 text-sm font-semibold text-primary tabular-nums">
                      Sale {formatQuantity(reduction)}
                    </span>
                  )}
                </div>
                {shownError && (
                  <p
                    className="mt-1 flex items-center justify-center gap-1 text-center text-sm text-destructive"
                    role="alert"
                  >
                    <AlertTriangle className="size-4 shrink-0" /> {shownError}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Keypad + navigation: always visible, never covered by a system keyboard. */}
          <div className="shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)]">
            <div className="mx-auto max-w-xl space-y-2 px-3 pt-3 pb-3">
              <Keypad onKey={onKey} compact={!coarse} />
              <div className="grid grid-cols-[1fr_1fr_1.6fr] gap-2">
                <Button
                  variant="outline"
                  className="h-14 text-base"
                  disabled={index === 0}
                  onClick={prev}
                >
                  <ChevronLeft /> Previous
                </Button>
                <Button
                  variant="outline"
                  className="h-14 text-base"
                  onClick={skip}
                >
                  <SkipForward /> Skip
                </Button>
                <Button className="h-14 text-base" onClick={next}>
                  {isLast ? (
                    <>
                      Review <ListChecks />
                    </>
                  ) : (
                    <>
                      Next <ChevronRight />
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <Review
          rows={rows}
          values={values}
          errorOf={errorOf}
          serverErrors={serverErrors}
          mode={mode}
          onPick={(productId) => {
            setDirection(1);
            setArrival("chosen");
            setCursor(productId);
            setView("count");
          }}
          onSubmit={onSubmit}
        />
      )}
    </div>
  );
}

function Review({
  rows,
  values,
  errorOf,
  serverErrors,
  mode,
  onPick,
  onSubmit,
}: Pick<
  Props,
  "rows" | "values" | "errorOf" | "serverErrors" | "mode" | "onSubmit"
> & { onPick: (productId: string) => void }) {
  const status = rows.map((row) => {
    const value = (values[row.productId] ?? "").trim();
    const error =
      value === ""
        ? null
        : (errorOf(row, value) ?? serverErrors[row.productId] ?? null);
    return { row, value, error, skipped: value === "" };
  });
  const skipped = status.filter((s) => s.skipped);
  const invalid = status.filter((s) => s.error);
  const firstInvalid = invalid[0];
  const nothing = skipped.length === rows.length;

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-xl px-3 py-3">
          <p className="px-1 pb-2 text-sm text-muted-foreground">
            {skipped.length === 0 && invalid.length === 0
              ? "All products counted. Tap any product to change it."
              : `${skipped.length ? `${skipped.length} not counted` : ""}${skipped.length && invalid.length ? " · " : ""}${invalid.length ? `${invalid.length} to fix` : ""}. Tap a product to count it.${skipped.length && !invalid.length && !nothing ? " Products this section doesn't have can stay blank." : ""}`}
          </p>
          <ol className="divide-y rounded-2xl border bg-card">
            {status.map(({ row, value, error, skipped: isSkipped }, i) => {
              const parsed = parseQuantity(value);
              const reduction =
                mode === "closing" && row.opening != null && parsed.ok
                  ? stockReduction(row.opening, parsed.value, row.adjustment ?? 0)
                  : null;
              return (
                <li key={row.productId}>
                  <button
                    type="button"
                    onClick={() => onPick(row.productId)}
                    className="flex w-full items-center gap-3 px-3 py-3 text-left active:bg-muted/50"
                  >
                    <span className="w-6 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {row.productName}
                      </span>
                      <span
                        className={cn(
                          "block text-xs",
                          error ? "text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {error ?? row.unit}
                        {reduction !== null &&
                          !error &&
                          ` · Sale ${formatQuantity(reduction)}`}
                      </span>
                      <WhoCounted productId={row.productId} />
                    </span>
                    {isSkipped ? (
                      <span className="rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                        Not counted
                      </span>
                    ) : (
                      <span
                        className={cn(
                          "text-lg font-semibold tabular-nums",
                          error && "text-destructive",
                        )}
                      >
                        {parsed.ok ? formatQuantity(parsed.value) : value}
                      </span>
                    )}
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      <div className="shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-xl gap-2 px-3 py-3">
          {firstInvalid ? (
            <Button
              className="h-14 flex-1 text-base"
              onClick={() => onPick(firstInvalid.row.productId)}
            >
              <Play /> Fix next
            </Button>
          ) : (
            <>
              {skipped.length > 0 && (
                <Button
                  variant={nothing ? "default" : "outline"}
                  className="h-14 flex-1 text-base"
                  onClick={() => onPick(skipped[0].row.productId)}
                >
                  <Play /> Count remaining ({skipped.length})
                </Button>
              )}
              {!nothing && (
                <Button className="h-14 flex-1 text-base" onClick={onSubmit}>
                  <Check /> Submit {mode}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
