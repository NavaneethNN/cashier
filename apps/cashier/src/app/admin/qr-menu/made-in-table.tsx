"use client";

import { type CSSProperties, useMemo, useState } from "react";
import { Check, Loader2, Minus, Save, Search, Undo2 } from "lucide-react";
import { cn } from "cn";
import { saveQrMadeIn } from "@/actions/qr-setup";
import { usePermit } from "@/components/permit";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import type { QrCategory, QrMenuItem } from "@/lib/data/qr";
import { chosenBy, type MadeIn, madeInChanges, toggleSection } from "@/lib/qr/made-in";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";

const DRAFT = "qr-made-in";

type Option = { id: string; name: string };

/**
 * Where every menu item is made, on one page: a row of section buttons per item, and one per
 * category that sets all of its items. Saved together.
 */
export function MadeInTable({ categories, items, sections }: { categories: QrCategory[]; items: QrMenuItem[]; sections: Option[] }) {
  const { canEdit } = usePermit();
  const action = useAction(saveQrMadeIn);
  const [query, setQuery] = useState("");
  const active = useMemo(() => items.filter((i) => i.isActive), [items]);
  const saved = useMemo<MadeIn>(
    () => Object.fromEntries(active.map((i) => [i.id, sections.filter((s) => i.sectionIds.includes(s.id)).map((s) => s.id)])),
    [active, sections],
  );
  // Unsaved choices belong to the saved ones they were made on, and are dropped once those change.
  const base = JSON.stringify(saved);
  const hasDraft = useHasDraft(canEdit ? DRAFT : null, base);
  const [edits, setEdits] = useState<{ base: string; picked: MadeIn } | null>(null);
  const picked = (edits?.base === base ? edits.picked : null) ?? (hasDraft ? loadDraft<MadeIn>(DRAFT, base) : null) ?? {};
  const changes = madeInChanges(saved, picked);
  const count = Object.keys(changes).length;
  const of = (id: string) => changes[id] ?? saved[id] ?? [];

  function choose(next: MadeIn) {
    const left = madeInChanges(saved, { ...changes, ...next });
    setEdits({ base, picked: left });
    if (Object.keys(left).length > 0) saveDraft(DRAFT, left, base);
    else clearDraft(DRAFT);
  }
  async function save() {
    const byId = new Map(active.map((i) => [i.id, i.sectionIds]));
    if (await action.run({ changes: Object.entries(changes).map(([itemId, sectionIds]) => ({ itemId, was: byId.get(itemId) ?? [], sectionIds })) }))
      clearDraft(DRAFT);
  }

  const q = query.trim().toLowerCase();
  const groups = categories
    .map((c) => ({ ...c, items: active.filter((i) => i.categoryId === c.id && i.name.toLowerCase().includes(q)) }))
    .filter((c) => c.items.length > 0);
  const choices = [{ id: null, name: "Every section" }, ...sections];
  const columns = { "--made-in": `minmax(9rem, 1.3fr) repeat(${choices.length}, minmax(0, 1fr))` } as CSSProperties;

  return (
    <div className="space-y-4" data-testid="made-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          Tap the sections that make each item. An order goes to the section serving the guest if it makes the item, else to another one that does.
        </p>
        <div className="relative w-full sm:w-64">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items" className="h-9 pl-8" aria-label="Search items" />
        </div>
      </div>

      {groups.length === 0 && (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {active.length === 0 ? "No menu items yet." : "No matching items."}
        </p>
      )}

      {groups.map((c) => {
        const lists = c.items.map((i) => of(i.id));
        const setAll = (id: string | null) => {
          const all = chosenBy(lists, id) === "all";
          choose(
            Object.fromEntries(
              c.items.map((i) => {
                const others = of(i.id).filter((x) => x !== id);
                return [i.id, id === null ? [] : all ? others : [...others, id]];
              }),
            ),
          );
        };
        return (
          <section key={c.id} className="overflow-hidden rounded-2xl border bg-card" style={columns} data-testid={`made-in-${c.name}`}>
            <Row
              className="border-b bg-muted/40"
              title={<h2 className="font-semibold">{c.name}</h2>}
              note={c.items.length > 1 ? `Set all ${c.items.length} items` : undefined}
            >
              {c.items.length > 1 &&
                choices.map((s) => (
                  <Choice
                    key={s.id ?? "every"}
                    name={s.name}
                    label={`${s.name} for all ${c.name}`}
                    state={chosenBy(lists, s.id)}
                    disabled={!canEdit || action.pending}
                    onClick={() => setAll(s.id)}
                  />
                ))}
            </Row>
            <ul className="divide-y">
              {c.items.map((i) => {
                const at = of(i.id);
                return (
                  <li key={i.id}>
                    <Row
                      className={i.id in changes ? "bg-warning/10" : undefined}
                      title={<span className="text-sm font-medium">{i.name}</span>}
                      note={i.id in changes ? "Not saved yet" : undefined}
                    >
                      {choices.map((s) => (
                        <Choice
                          key={s.id ?? "every"}
                          name={s.name}
                          label={`${i.name}: ${s.name}`}
                          state={(s.id === null ? at.length === 0 : at.includes(s.id)) ? "all" : "none"}
                          disabled={!canEdit || action.pending}
                          onClick={() => choose({ [i.id]: s.id === null ? [] : toggleSection(at, s.id) })}
                        />
                      ))}
                    </Row>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {canEdit && count > 0 && (
        <div
          className="sticky bottom-[calc(var(--work-bar)+1rem)] z-20 flex items-center gap-2 rounded-2xl border bg-card p-3 shadow-lg sm:pl-5"
          role="status"
          data-testid="made-in-unsaved"
        >
          <p className="mr-auto text-sm font-medium">
            {count} {count === 1 ? "item" : "items"} changed
          </p>
          <Button
            variant="outline"
            size="lg"
            disabled={action.pending}
            onClick={() => {
              setEdits(null);
              clearDraft(DRAFT);
            }}
          >
            <Undo2 /> Discard
          </Button>
          <Button size="lg" disabled={action.pending} onClick={save} data-testid="made-in-save">
            {action.pending ? <Loader2 className="animate-spin" /> : <Save />} Save
          </Button>
        </div>
      )}
    </div>
  );
}

/** Name first, then the buttons: under it on a phone, in columns that line up on a wider screen. */
function Row({ title, note, className, children }: { title: React.ReactNode; note?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("grid gap-2 px-3 py-2.5 sm:px-4 lg:grid-cols-(--made-in) lg:items-center", className)}>
      <div className="min-w-0">
        {title}
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-3 lg:contents">{children}</div>
    </div>
  );
}

/** One section's button. `some`: only some of a category's items have it. */
function Choice({
  name,
  label,
  state,
  disabled,
  onClick,
}: {
  name: string;
  label: string;
  state: "all" | "some" | "none";
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "some" ? "mixed" : state === "all"}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex h-10 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default",
        state === "all"
          ? "border-primary bg-primary font-medium text-primary-foreground"
          : state === "some"
            ? "border-primary/50 bg-primary/10 text-primary"
            : "bg-background text-muted-foreground enabled:hover:bg-muted",
      )}
    >
      {state === "all" ? <Check className="size-4 shrink-0" aria-hidden /> : state === "some" ? <Minus className="size-4 shrink-0" aria-hidden /> : null}
      <span className="truncate">{name}</span>
    </button>
  );
}
