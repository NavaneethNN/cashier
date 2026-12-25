"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, History, Loader2, Lock, Save } from "lucide-react";
import { cn } from "cn";
import { clearOpening, saveOpening } from "@/actions/openings";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";
import type { CountShift } from "@/lib/count-shift";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { formatQuantity } from "@/lib/quantity";

/** One section and shift on the physical opening screen (see getOpeningScreen). */
export type OpeningCardData = {
  sectionId: string;
  section: string;
  shift: CountShift;
  products: { id: string; name: string; unit: string }[];
  saved: { figures: Record<string, number>; by: string | null; at: string } | null;
  carried: { figures: Record<string, number>; label: string; by: string | null } | null;
  carriedFrom: string;
  locked: boolean;
  version: string | null;
};

const text = (n: number | undefined) => (n === undefined ? "" : formatQuantity(n));

/** The figures a form opens with: what was saved, else what carries forward. */
function startingFigures(card: OpeningCardData): Record<string, string> {
  const from = card.saved?.figures ?? card.carried?.figures ?? {};
  return Object.fromEntries(card.products.map((p) => [p.id, text(from[p.id])]));
}

const draftKey = (date: string, card: OpeningCardData) => `opening:${date}:${card.sectionId}:${card.shift}`;

/**
 * The physical opening of one section and shift: a figure per product (sums such as 10+2
 * allowed, blank = not counted), prefilled with what was saved or, until then, with the
 * closing count it carries forward from. Unsaved figures stay on this device.
 */
export function OpeningCard({ date, card }: { date: string; card: OpeningCardData }) {
  const router = useRouter();
  const key = draftKey(date, card);
  const initial = useMemo(() => startingFigures(card), [card]);
  const [figures, setFigures] = useState<Record<string, string>>(initial);
  const [typed, setTyped] = useState(false);
  const [clearing, setClearing] = useState(false);
  const save = useAction(saveOpening);
  const clear = useAction(clearOpening);
  const errors = save.fieldErrors;

  // Figures typed on this device over the same saved version, kept after a reload: offered back.
  const hasDraft = useHasDraft(card.locked ? null : key, card.version);

  const dirty = card.products.some((p) => (figures[p.id] ?? "") !== (initial[p.id] ?? ""));
  const filled = card.products.filter((p) => (figures[p.id] ?? "").trim() !== "").length;
  const set = (id: string, value: string) => {
    const next = { ...figures, [id]: value };
    setFigures(next);
    setTyped(true);
    saveDraft(key, next, card.version);
  };

  const status = card.locked ? (
    <span className="flex items-center gap-1.5 text-success">
      <Lock className="size-3.5" /> Closing locked: this opening can no longer change
    </span>
  ) : card.saved ? (
    <span>
      Saved{card.saved.by ? ` by ${card.saved.by}` : ""} · {card.saved.at}
    </span>
  ) : card.carried ? (
    <span className="text-amber-700">Not saved yet: filled from the {card.carried.label}</span>
  ) : (
    <span className="text-amber-700">Not entered yet (the {card.carriedFrom} is not submitted)</span>
  );

  return (
    <section className="rounded-2xl border bg-card" data-testid={`opening-${card.section.toLowerCase()}-${card.shift.toLowerCase()}`}>
      <header className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{card.section}</h3>
          <p className="text-xs text-muted-foreground">{status}</p>
        </div>
        <p className="text-xs text-muted-foreground">
          {filled} of {card.products.length} filled
        </p>
      </header>
      {card.products.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">No Stock Closing products are set for this section.</p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save.run({ date, sectionId: card.sectionId, shift: card.shift, figures, base: card.version })) {
              clearDraft(key);
              setTyped(false);
              router.refresh();
            }
          }}
        >
          {hasDraft && !typed && (
            <div className="flex flex-wrap items-center gap-2 border-b bg-amber-50 px-4 py-2 text-xs text-amber-900">
              <CircleAlert className="size-3.5" /> Figures typed on this device were not saved.
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setFigures({ ...initial, ...(loadDraft<Record<string, string>>(key, card.version) ?? {}) });
                  setTyped(true);
                }}
              >
                Show them
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => clearDraft(key)}>
                Discard
              </Button>
            </div>
          )}
          <ul className="divide-y">
            {card.products.map((p) => {
              const carried = card.carried?.figures[p.id];
              return (
                <li key={p.id} className="flex items-center gap-3 px-4 py-2">
                  <label htmlFor={`${key}:${p.id}`} className="min-w-0 flex-1 text-sm">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.unit}
                      {card.saved && carried !== undefined && <> · closing {formatQuantity(carried)}</>}
                    </span>
                    {errors[p.id] && <span className="block text-xs text-destructive">{errors[p.id]}</span>}
                  </label>
                  <Input
                    id={`${key}:${p.id}`}
                    value={figures[p.id] ?? ""}
                    onChange={(e) => set(p.id, e.target.value)}
                    inputMode="decimal"
                    autoComplete="off"
                    disabled={card.locked}
                    aria-invalid={Boolean(errors[p.id]) || undefined}
                    className={cn("h-10 w-28 text-right tabular-nums", errors[p.id] && "border-destructive")}
                    data-testid={`opening-input-${p.name}`}
                  />
                </li>
              );
            })}
          </ul>
          {!card.locked && (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
              {card.saved && (
                <Button type="button" variant="ghost" onClick={() => setClearing(true)} disabled={save.pending || clear.pending}>
                  <History /> Use closing figures
                </Button>
              )}
              <Button type="submit" size="lg" disabled={save.pending || (Boolean(card.saved) && !dirty)}>
                {save.pending ? <Loader2 className="animate-spin" /> : <Save />} {card.saved ? "Save changes" : "Save opening"}
              </Button>
            </div>
          )}
        </form>
      )}
      <ConfirmDialog
        open={clearing}
        onOpenChange={setClearing}
        title={`Remove the saved ${card.section} opening?`}
        description={
          card.carried
            ? `The sheet goes back to the ${card.carried.label}.`
            : `The sheet's physical opening stays blank until the ${card.carriedFrom} is submitted.`
        }
        confirmLabel="Remove"
        destructive
        pending={clear.pending}
        onConfirm={async () => {
          if (await clear.run({ date, sectionId: card.sectionId, shift: card.shift, base: card.version })) {
            clearDraft(key);
            setClearing(false);
            router.refresh();
          }
        }}
      />
    </section>
  );
}
