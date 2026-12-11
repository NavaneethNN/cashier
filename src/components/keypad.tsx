"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Delete } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  isExpression,
  normalizeExpression,
  parseQuantity,
} from "@/lib/quantity";

export type KeypadKey =
  | "0"
  | "1"
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "."
  | "+"
  | "-"
  | "back"
  | "clear"
  | "=";

const COARSE = "(pointer: coarse)";

function subscribeCoarse(onChange: () => void) {
  const mq = window.matchMedia(COARSE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/**
 * True on touch-first devices (phones, tablets). There the on-screen keypad
 * replaces the system keyboard, so it never covers the form's buttons and
 * `+` / `−` are always one tap away.
 */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribeCoarse,
    () => window.matchMedia(COARSE).matches,
    () => false,
  );
}

/**
 * Applies one keypad key to the typed text, keeping it well-formed. `decimals`
 * limits each number's decimal places (0: whole numbers only, 2: rupees and paise).
 */
export function applyKey(value: string, key: KeypadKey, decimals = 3): string {
  const text = normalizeExpression(value);
  const last = text.at(-1) ?? "";
  const term = text.split(/[+-]/).at(-1) ?? "";
  switch (key) {
    case "back":
      return text.slice(0, -1);
    case "clear":
      return "";
    case "=": {
      const parsed = parseQuantity(text);
      return parsed.ok ? String(parsed.value) : text;
    }
    case "+":
    case "-":
      if (text === "") return "";
      if (last === "+" || last === "-") return text.slice(0, -1) + key;
      return (last === "." ? text.slice(0, -1) : text) + key;
    case ".":
      if (decimals === 0 || term.includes(".")) return text;
      return text + (term === "" ? "0." : ".");
    default: {
      // Max `decimals` decimals per number; replace a lone leading zero.
      const typed = term.split(".")[1];
      if (typed !== undefined && typed.length >= decimals) return text;
      if (term === "0") return text.slice(0, -1) + key;
      if (text.length >= 40) return text;
      return text + key;
    }
  }
}

const ROWS: {
  key: KeypadKey;
  label: ReactNode;
  aria?: string;
  tone?: "op" | "muted";
}[][] = [
  [
    { key: "1", label: "1" },
    { key: "2", label: "2" },
    { key: "3", label: "3" },
    {
      key: "back",
      label: <Delete className="size-6" />,
      aria: "Delete",
      tone: "muted",
    },
  ],
  [
    { key: "4", label: "4" },
    { key: "5", label: "5" },
    { key: "6", label: "6" },
    { key: "+", label: "+", aria: "Plus", tone: "op" },
  ],
  [
    { key: "7", label: "7" },
    { key: "8", label: "8" },
    { key: "9", label: "9" },
    { key: "-", label: "−", aria: "Minus", tone: "op" },
  ],
  [
    { key: "clear", label: "C", aria: "Clear", tone: "muted" },
    { key: "0", label: "0" },
    { key: ".", label: ".", aria: "Decimal point" },
    { key: "=", label: "=", aria: "Calculate", tone: "op" },
  ],
];

/** Keeps focus in the active input while a key is tapped. */
const keepFocus = (e: React.PointerEvent | React.MouseEvent) =>
  e.preventDefault();

export function Keypad({
  onKey,
  compact = false,
  noDecimal = false,
  className,
}: {
  onKey: (key: KeypadKey) => void;
  compact?: boolean;
  /** Whole numbers only: the decimal key is disabled. */
  noDecimal?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn("grid grid-cols-4 gap-1.5", className)}
      role="group"
      aria-label="Number keypad"
    >
      {ROWS.flat().map(({ key, label, aria, tone }) => (
        <button
          key={key}
          type="button"
          aria-label={aria ?? String(label)}
          disabled={noDecimal && key === "."}
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={() => {
            navigator.vibrate?.(8);
            onKey(key);
          }}
          className={cn(
            "flex items-center justify-center rounded-xl text-2xl font-semibold tabular-nums transition-colors select-none active:scale-[0.97] touch-manipulation disabled:opacity-30",
            compact ? "h-12" : "h-14",
            tone === "op"
              ? "bg-primary/15 text-primary active:bg-primary/25"
              : tone === "muted"
                ? "bg-muted text-muted-foreground active:bg-muted/70"
                : "bg-secondary text-secondary-foreground active:bg-secondary/70",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Shows "= 12" for sums, or the parse error, under a quantity field. */
export function ExpressionHint({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  if (!isExpression(value)) return null;
  const parsed = parseQuantity(value);
  return (
    <span
      className={cn(
        "tabular-nums",
        parsed.ok ? "text-primary" : "text-muted-foreground",
        className,
      )}
    >
      {parsed.ok ? `= ${parsed.value}` : "…"}
    </span>
  );
}

/**
 * Keypad docked to the bottom of the screen while a field is being edited
 * (manual sheet, edit form). Previous / Next walk through the fields.
 */
export function DockedKeypad({
  title,
  value,
  onKey,
  onPrev,
  onNext,
  onDone,
  canPrev,
  canNext,
  noDecimal,
}: {
  noDecimal?: boolean;
  title: ReactNode;
  value: string;
  onKey: (key: KeypadKey) => void;
  onPrev: () => void;
  onNext: () => void;
  onDone: () => void;
  canPrev: boolean;
  canNext: boolean;
}) {
  return (
    <div
      id="docked-keypad"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/98 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgb(30_64_120/0.08)] backdrop-blur"
    >
      <div className="mx-auto max-w-3xl space-y-2 px-3 pt-2 pb-2">
        <div className="flex items-center justify-between gap-3 px-1 text-sm">
          <span className="min-w-0 truncate font-medium">{title}</span>
          <span className="flex shrink-0 items-baseline gap-2">
            <span className="font-semibold tabular-nums">{value || "—"}</span>
            <ExpressionHint value={value} />
          </span>
        </div>
        <Keypad onKey={onKey} compact noDecimal={noDecimal} />
        <div className="grid grid-cols-3 gap-1.5">
          <Button
            type="button"
            variant="outline"
            className="h-12"
            disabled={!canPrev}
            onPointerDown={keepFocus}
            onClick={onPrev}
          >
            <ChevronLeft /> Prev
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-12"
            disabled={!canNext}
            onPointerDown={keepFocus}
            onClick={onNext}
          >
            Next <ChevronRight />
          </Button>
          <Button type="button" className="h-12" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Scrolls the field being edited into the space between the sticky header
 * and the docked keypad (waits a frame so a just-opened keypad is measured).
 */
export function revealAboveKeypad(el: Element | null | undefined, top = 76) {
  if (!el) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const dock = document.getElementById("docked-keypad");
      const bottom =
        (dock?.getBoundingClientRect().top ?? window.innerHeight) - 12;
      const r = el.getBoundingClientRect();
      if (r.top >= top && r.bottom <= bottom) return;
      const target = Math.max(top, (top + bottom) / 2 - r.height / 2);
      window.scrollBy({ top: r.top - target, behavior: "smooth" });
    }),
  );
}

/** Height reserved under content while the docked keypad is open. */
export const DOCKED_KEYPAD_SPACE = "pb-[380px]";
