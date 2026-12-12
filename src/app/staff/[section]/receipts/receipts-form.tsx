"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save, Search, X } from "lucide-react";
import { cn } from "cn";
import { saveMovements } from "@/actions/movements";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";
import type { CountShift } from "@/lib/count-shift";
import { formatQuantity, isExpression, parseOptionalQuantity } from "@/lib/quantity";

type Row = {
  productId: string;
  productName: string;
  unit: string;
  receipt: number | null;
  rejection: number | null;
  enteredBy: string | null;
};

type Field = "receipt" | "rejection";
type Values = Record<string, Record<Field, string>>;

const text = (n: number | null) => (n === null ? "" : String(n));

/**
 * Receipt and rejection per product, for one section and shift. Separate from the
 * closing count. Blank means none; sums like "10+5" are allowed, so stock received
 * more than once in a shift can be added up. Unsaved changes are kept on this device.
 */
type Props = {
  sectionId: string;
  sectionSlug: string;
  businessDate: string;
  shift: CountShift;
  locked: boolean;
  rows: Row[];
};

const subscribeNoop = () => () => {};

export function ReceiptsForm(props: Props) {
  // Rendered again after hydration, with this device's unsaved changes.
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  return <ReceiptsFormInner key={hydrated ? "client" : "server"} restore={hydrated} {...props} />;
}

function ReceiptsFormInner({
  sectionId,
  sectionSlug,
  businessDate,
  shift,
  locked,
  rows,
  restore,
}: Props & { restore: boolean }) {
  const router = useRouter();
  const saved = useMemo<Values>(
    () => Object.fromEntries(rows.map((r) => [r.productId, { receipt: text(r.receipt), rejection: text(r.rejection) }])),
    [rows],
  );
  const draftKey = `kgc:receipts:${sectionSlug}:${businessDate}:${shift}`;
  const [values, setValues] = useState<Values>(() => {
    if (!restore) return saved;
    try {
      const draft = JSON.parse(localStorage.getItem(draftKey) ?? "null") as Values | null;
      if (draft) return { ...saved, ...Object.fromEntries(Object.entries(draft).filter(([id]) => id in saved)) };
    } catch {}
    return saved;
  });
  const [query, setQuery] = useState("");
  const action = useAction(saveMovements);

  // Changed when the quantity differs from what is saved ("10+5" is the same as 15).
  const differs = (now: string, before: number | null) => {
    const p = parseOptionalQuantity(now);
    return !p.ok || p.value !== before;
  };
  const changed = rows.filter(
    (r) =>
      differs(values[r.productId]?.receipt ?? "", r.receipt) ||
      differs(values[r.productId]?.rejection ?? "", r.rejection),
  );

  useEffect(() => {
    // Only the hydrated form touches this device's draft (the first, server-rendered one would wipe it).
    if (!restore) return;
    try {
      if (changed.length === 0) localStorage.removeItem(draftKey);
      else
        localStorage.setItem(
          draftKey,
          JSON.stringify(Object.fromEntries(changed.map((r) => [r.productId, values[r.productId]]))),
        );
    } catch {}
    if (changed.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed, draftKey, values, restore]);

  const set = (productId: string, field: Field, v: string) =>
    setValues((prev) => ({ ...prev, [productId]: { ...prev[productId], [field]: v } }));

  const q = query.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.productName.toLowerCase().includes(q)) : rows;
  const entered = (field: Field) =>
    rows.filter((r) => {
      const p = parseOptionalQuantity(values[r.productId]?.[field]);
      return p.ok && p.value !== null && p.value !== 0;
    }).length;

  async function save() {
    const ok = await action.run({
      sectionId,
      businessDate,
      shift,
      values: Object.fromEntries(changed.map((r) => [r.productId, values[r.productId]])),
    });
    if (ok) {
      try {
        localStorage.removeItem(draftKey);
      } catch {}
      router.refresh();
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span className="rounded-full border bg-card px-3 py-1">
          Receipt: <span className="font-medium text-foreground">{entered("receipt")}</span> products
        </span>
        <span className="rounded-full border bg-card px-3 py-1">
          Rejection: <span className="font-medium text-foreground">{entered("rejection")}</span> products
        </span>
      </div>

      {rows.length > 8 && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a product"
            className="h-11 pl-9"
            aria-label="Find a product"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}

      <ul className="space-y-2" data-testid="receipts-list">
        {shown.map((r) => {
          const isChanged = changed.includes(r);
          return (
            <li
              key={r.productId}
              className={cn("rounded-xl border bg-card p-3", isChanged && "border-primary/50 bg-primary/5")}
              data-testid={`receipt-row-${r.productName}`}
            >
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <p className="min-w-0 font-medium">
                  {r.productName}
                  {r.unit && <span className="ml-1 text-xs text-muted-foreground">({r.unit})</span>}
                </p>
                {r.enteredBy && !isChanged && <span className="shrink-0 text-xs text-muted-foreground">{r.enteredBy}</span>}
                {isChanged && <span className="shrink-0 text-xs font-medium text-primary">Not saved</span>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(["receipt", "rejection"] as const).map((field) => {
                  const id = `${r.productId}-${field}`;
                  const raw = values[r.productId]?.[field] ?? "";
                  const parsed = parseOptionalQuantity(raw);
                  const error = action.fieldErrors[`${r.productId}:${field}`] ?? (parsed.ok ? null : parsed.error);
                  return (
                    <div key={field} className="space-y-1">
                      <label htmlFor={id} className="text-xs text-muted-foreground">
                        {field === "receipt" ? "Receipt" : "Rejection"}
                      </label>
                      <Input
                        id={id}
                        value={raw}
                        onChange={(e) => set(r.productId, field, e.target.value)}
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="—"
                        disabled={locked || action.pending || !restore}
                        aria-invalid={error ? true : undefined}
                        data-testid={`${field}-${r.productName}`}
                        className="h-11 text-base tabular-nums"
                      />
                      {error ? (
                        <p className="text-xs text-destructive">{error}</p>
                      ) : parsed.ok && parsed.value !== null && isExpression(raw) ? (
                        <p className="text-xs text-muted-foreground">= {formatQuantity(parsed.value)}</p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </li>
          );
        })}
        {shown.length === 0 && (
          <li className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No product matches “{query}”.
          </li>
        )}
      </ul>

      {!locked && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 backdrop-blur supports-backdrop-filter:bg-card/85">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {changed.length === 0
                ? "All saved"
                : `${changed.length} product${changed.length === 1 ? "" : "s"} not saved`}
            </p>
            <Button
              size="lg"
              className="h-12 min-w-36 text-base"
              disabled={changed.length === 0 || action.pending}
              onClick={save}
              data-testid="receipts-save"
            >
              {action.pending ? <Loader2 className="animate-spin" /> : <Save />} Save
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
