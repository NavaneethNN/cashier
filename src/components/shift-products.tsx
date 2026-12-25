"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, CircleAlert, Loader2, Save } from "lucide-react";
import { cn } from "cn";
import { setShiftProducts } from "@/actions/openings";
import { Button } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { VISTA_GROUPS, vistaKey } from "@/lib/vista-products";

const DRAFT_KEY = "shift-products";

export type ShiftProductsData = {
  /** Today's products common to both shifts (vistaKey). */
  common: string[];
  /** When the split was last saved (the save check), or null: never. */
  version: string | null;
  /** "Saved by … · 25-12-2026 10:30, in use from 25-12-2026", or null. */
  note: string | null;
  /** Today's business date, dd-mm-yyyy. */
  today: string;
};

/**
 * Physical opening → Shift products (Operation 2): mark each Stock Closing product common to
 * both shifts (the Morning closing is the Evening opening) or separate per shift (each
 * shift's closing is the same shift's opening the next day). Saved from today on; unsaved
 * choices stay on this device.
 */
export function ShiftProducts({ data }: { data: ShiftProductsData }) {
  const router = useRouter();
  const initial = useMemo(() => new Set(data.common), [data.common]);
  const [common, setCommon] = useState<Set<string>>(initial);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const save = useAction(setShiftProducts);
  const hasDraft = useHasDraft(DRAFT_KEY, data.version);

  const groups = useMemo(
    () => VISTA_GROUPS.map((g) => ({ title: g.title, products: g.products.map((name) => ({ name, key: vistaKey(name) })) })),
    [],
  );
  const all = useMemo(() => groups.flatMap((g) => g.products.map((p) => p.key)), [groups]);
  const separate = all.length - common.size;
  const dirty = all.some((k) => common.has(k) !== initial.has(k));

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

  return (
    <section className="rounded-xl border bg-card shadow-xs" data-testid="shift-products">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="min-w-0">
          <span className="block font-semibold">Shift products</span>
          <span className="block text-xs text-muted-foreground" data-testid="shift-products-summary">
            {initial.size} common to both shifts · {all.length - initial.size} separate per shift
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
          {open ? "Close" : "Change"}
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
        </span>
      </button>

      {hasDraft && !typed && (
        <div className="flex flex-wrap items-center gap-2 border-t bg-amber-50 px-4 py-2 text-xs text-amber-900">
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
                setOpen(true);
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

      {open && (
        <form
          className="border-t"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save.run({ common: [...common], base: data.version })) {
              clearDraft(DRAFT_KEY);
              setTyped(false);
              router.refresh();
            }
          }}
        >
          <div className="space-y-1 px-4 py-3 text-xs text-muted-foreground">
            <p>
              <strong className="text-foreground">Common:</strong> one stock for both shifts. The Morning closing becomes the Evening opening, and the
              Full day takes the Morning opening and the Evening closing.
            </p>
            <p>
              <strong className="text-foreground">Separate:</strong> each shift has its own stock. The Morning closing becomes the next day&apos;s Morning
              opening (Evening likewise), and the Full day adds both shifts.
            </p>
            <p>A change applies from today ({data.today}); earlier days keep what they had, and locked sheets never change.</p>
            {data.note && <p>{data.note}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-y bg-muted/40 px-4 py-2">
            <Button type="button" size="sm" variant="outline" onClick={() => update(new Set(all))} disabled={save.pending}>
              All common
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => update(new Set())} disabled={save.pending}>
              All separate
            </Button>
            <span className="ml-auto text-xs text-muted-foreground">
              {common.size} common · {separate} separate
            </span>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {groups.map((g) => (
              <fieldset key={g.title} className="border-b last:border-b-0">
                <legend className="sr-only">{g.title}</legend>
                <p className="bg-muted/30 px-4 py-1.5 text-xs font-medium text-muted-foreground">{g.title}</p>
                <ul className="divide-y">
                  {g.products.map((p) => {
                    const isCommon = common.has(p.key);
                    return (
                      <li key={p.key} className="flex items-center gap-3 px-4 py-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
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
                              disabled={save.pending}
                              className={cn(
                                "min-h-10 touch-manipulation rounded-md px-3 text-xs font-medium transition-colors",
                                isCommon === o.value
                                  ? o.value
                                    ? "bg-card text-foreground shadow-sm ring-1 ring-border"
                                    : "bg-amber-100 text-amber-900 shadow-sm ring-1 ring-amber-300"
                                  : "text-muted-foreground hover:bg-card/60",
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
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
            {dirty && (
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
                Undo changes
              </Button>
            )}
            <Button type="submit" size="lg" disabled={save.pending || !dirty}>
              {save.pending ? <Loader2 className="animate-spin" /> : <Save />} Save shift products
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
