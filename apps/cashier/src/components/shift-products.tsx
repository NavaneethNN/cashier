"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Info, Loader2, Save, Search, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { setShiftProducts } from "@/actions/openings";
import { ScrollPanel } from "@/components/scroll-panel";
import { usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import type { CatalogGroup } from "@/lib/catalog";
import { vistaKey } from "@/lib/vista-products";

const DRAFT_KEY = "shift-products";

export type ShiftProductsData = {
  /** Today's products common to both shifts (vistaKey). */
  common: string[];
  /** The Stock Closing products, under their categories. */
  groups: CatalogGroup[];
  /** When the split was last saved (the save check), or null: never. */
  version: string | null;
  /** "Saved by … · 25-12-2026 10:30, in use from 25-12-2026", or null. */
  note: string | null;
  /** Today's business date, dd-mm-yyyy. */
  today: string;
};

type Show = "all" | "common" | "separate" | "changed";

/**
 * Physical opening → Shift products (Operation 2): mark each Stock Closing product common to
 * both shifts (the Morning closing is the Evening opening) or separate per shift (each
 * shift's closing is the same shift's opening the next day). Saved from today on; unsaved
 * choices stay on this device. The list scrolls inside its card, with search, a filter
 * and the save bar always in view.
 */
export function ShiftProducts({ data }: { data: ShiftProductsData }) {
  const router = useRouter();
  const initial = useMemo(() => new Set(data.common), [data.common]);
  const [common, setCommon] = useState<Set<string>>(initial);
  const [typed, setTyped] = useState(false);
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const { canEdit } = usePermit();
  const save = useAction(setShiftProducts);
  const hasDraft = useHasDraft(DRAFT_KEY, data.version);

  const groups = useMemo(
    () => data.groups.map((g) => ({ title: g.title, products: g.products.map((name) => ({ name, key: vistaKey(name) })) })),
    [data.groups],
  );
  const all = useMemo(() => groups.flatMap((g) => g.products.map((p) => p.key)), [groups]);
  const separate = all.length - common.size;
  const changed = all.filter((k) => common.has(k) !== initial.has(k)).length;

  const update = (next: Set<string>) => {
    setCommon(next);
    setTyped(true);
    // Back to what is saved: nothing to keep on the device.
    if (all.every((k) => next.has(k) === initial.has(k))) clearDraft(DRAFT_KEY);
    else saveDraft(DRAFT_KEY, [...next], data.version);
  };
  const toggle = (key: string, isCommon: boolean) => {
    const next = new Set(common);
    if (isCommon) next.add(key);
    else next.delete(key);
    update(next);
  };

  const q = query.trim().toLowerCase();
  const visible = (p: { name: string; key: string }) =>
    (!q || p.name.toLowerCase().includes(q)) &&
    (show === "all" ||
      (show === "common" && common.has(p.key)) ||
      (show === "separate" && !common.has(p.key)) ||
      (show === "changed" && common.has(p.key) !== initial.has(p.key)));
  const shownGroups = groups.map((g) => ({ ...g, products: g.products.filter(visible) })).filter((g) => g.products.length > 0);

  const filters: { key: Show; label: string; n: number }[] = [
    { key: "all", label: "All", n: all.length },
    { key: "common", label: "Common", n: common.size },
    { key: "separate", label: "Separate", n: separate },
    ...(changed > 0 ? [{ key: "changed" as const, label: "Changed", n: changed }] : []),
  ];

  return (
    <section data-scroll-frame className="overflow-hidden rounded-xl border bg-card shadow-xs" data-testid="shift-products">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Shift products</h2>
          <p className="text-xs text-muted-foreground" data-testid="shift-products-summary">
            {initial.size} common to both shifts · {all.length - initial.size} separate per shift
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a product" className="h-9 pr-8 pl-8" aria-label="Find a product" />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </header>

      {/* What the two choices mean: side by side on a computer, one tap away on a phone. */}
      <div className="hidden gap-2 border-b bg-muted/30 px-4 py-3 text-xs sm:grid sm:grid-cols-2">
        <Meanings />
      </div>
      <details className="border-b bg-muted/30 px-4 py-2 text-xs sm:hidden">
        <summary className="cursor-pointer font-medium text-muted-foreground">What Common and Separate mean</summary>
        <div className="mt-2 grid gap-2">
          <Meanings />
        </div>
      </details>

      {/* Show and set all. */}
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Show">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={show === f.key}
              onClick={() => setShow(f.key)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium",
                show === f.key ? "border-foreground/80 bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {f.label} <span className="tabular-nums opacity-60">{f.n}</span>
            </button>
          ))}
        </div>
        {canEdit && (
          <div className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>Set all to</span>
            <Button type="button" size="sm" variant="outline" onClick={() => update(new Set(all))} disabled={save.pending}>
              Common
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => update(new Set())} disabled={save.pending}>
              Separate
            </Button>
          </div>
        )}
      </div>

      {canEdit && hasDraft && !typed && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <CircleAlert className="size-3.5" /> Shift product choices made on this device were not saved.
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const keys = loadDraft<string[]>(DRAFT_KEY, data.version);
              if (keys) {
                setCommon(new Set(keys.filter((k) => all.includes(k))));
                setTyped(true);
              }
            }}
          >
            Show them
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => clearDraft(DRAFT_KEY)}>
            Discard
          </Button>
        </div>
      )}

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await save.run({ common: [...common], base: data.version })) {
            clearDraft(DRAFT_KEY);
            setTyped(false);
            router.refresh();
          }
        }}
      >
        <ScrollPanel testId="shift-products-scroll" reserve={48}>
          {shownGroups.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No product matches.</p>}
          {shownGroups.map((g) => (
            <fieldset key={g.title}>
              <legend className="sr-only">{g.title}</legend>
              <p className="sticky top-0 z-10 flex items-center justify-between border-b bg-muted px-4 py-1.5 text-xs font-medium text-muted-foreground">
                <span>{g.title}</span>
                <span className="font-normal tabular-nums">{g.products.length}</span>
              </p>
              <ul className="grid lg:grid-cols-2">
                {g.products.map((p) => {
                  const isCommon = common.has(p.key);
                  const edited = isCommon !== initial.has(p.key);
                  return (
                    <li key={p.key} className={cn("flex items-center gap-3 border-b px-4 py-1.5 lg:odd:border-r", edited && "bg-amber-50/70")}>
                      <span className="min-w-0 flex-1 text-sm font-medium break-words">
                        {p.name}
                        {edited && <span className="ml-1.5 text-[11px] font-normal text-amber-700">changed</span>}
                      </span>
                      <div className="grid shrink-0 grid-cols-2 gap-0.5 rounded-lg border bg-muted/60 p-0.5" role="group" aria-label={p.name}>
                        {[
                          { value: true, label: "Common" },
                          { value: false, label: "Separate" },
                        ].map((o) => (
                          <button
                            key={o.label}
                            type="button"
                            aria-pressed={isCommon === o.value}
                            onClick={() => toggle(p.key, o.value)}
                            disabled={!canEdit || save.pending}
                            className={cn(
                              "h-8 min-w-[4.75rem] touch-manipulation rounded-md border px-2.5 text-xs font-medium transition-colors",
                              isCommon === o.value
                                ? o.value
                                  ? "border-primary/30 bg-primary/10 font-semibold text-primary shadow-sm"
                                  : "border-amber-300 bg-amber-100 font-semibold text-amber-900 shadow-sm"
                                : "border-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground",
                            )}
                            data-testid={`shift-product-${o.value ? "common" : "separate"}-${p.name}`}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          ))}
        </ScrollPanel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-card px-4 py-3">
          <p className="flex min-w-0 items-start gap-1.5 text-xs text-muted-foreground" aria-live="polite">
            {changed > 0 ? (
              <span className="font-medium text-amber-700">
                {changed} {changed === 1 ? "change" : "changes"} not saved · applies from today ({data.today})
              </span>
            ) : (
              <>
                <Info className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  {data.note ?? "Not set yet."} Changes apply from today ({data.today}); earlier days and locked sheets keep what they had.
                </span>
              </>
            )}
          </p>
          <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
            {changed > 0 && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCommon(initial);
                  setTyped(false);
                  clearDraft(DRAFT_KEY);
                }}
                disabled={save.pending}
              >
                <Undo2 /> Undo
              </Button>
            )}
            {canEdit && (
              <Button type="submit" size="lg" disabled={save.pending || changed === 0}>
                {save.pending ? <Loader2 className="animate-spin" /> : <Save />} Save shift products
              </Button>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}

function Meanings() {
  return (
    <>
      <p className="rounded-lg border bg-card px-3 py-2">
        <span className="block font-semibold text-primary">Common</span>
        <span className="text-muted-foreground">
          One stock for both shifts. The Morning closing becomes the Evening opening; the Full day takes the Morning opening and the Evening closing.
        </span>
      </p>
      <p className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
        <span className="block font-semibold text-amber-900">Separate per shift</span>
        <span className="text-muted-foreground">
          Each shift keeps its own stock. The Morning closing becomes the next day&apos;s Morning opening (Evening likewise); the Full day adds both shifts.
        </span>
      </p>
    </>
  );
}
