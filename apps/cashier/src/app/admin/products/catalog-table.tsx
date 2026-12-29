"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Loader2, Pencil, Save, Search, Undo2 } from "lucide-react";
import { cn } from "cn";
import { saveSectionAssignments, setProductActive } from "@/actions/products";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EditOnly, usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";
import { Switch } from "@kg/ui/switch";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { type AssignmentEdits, pairKey, pendingEdits, shownPairs, toChanges } from "@/lib/section-assignments";
import { ProductFormDialog } from "./product-dialogs";
import type { ProductRow, SectionInfo } from "./types";

/** Unsaved show/hide ticks, kept on this device until saved or discarded. */
export const SECTIONS_DRAFT_KEY = "product-sections";

const checkboxClass = "size-5 shrink-0 cursor-pointer rounded border-input accent-[var(--primary)]";
const subscribeNoop = () => () => {};

type Props = { products: ProductRow[]; sections: SectionInfo[]; units: string[] };

export function CatalogTable(props: Props) {
  // The search lives here so it survives the remount below.
  const [query, setQuery] = useState("");
  // Rendered again after hydration, with this device's unsaved ticks.
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  return <CatalogTableInner key={hydrated ? "client" : "server"} restore={hydrated} query={query} setQuery={setQuery} {...props} />;
}

type InnerProps = Props & { restore: boolean; query: string; setQuery: (query: string) => void };

/**
 * The catalogue as a grid: one checkbox per section says whether that
 * section's staff count the product. Ticks are saved together.
 */
function CatalogTableInner({ products, sections, units, restore, query, setQuery }: InnerProps) {
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [toggling, setToggling] = useState<ProductRow | null>(null);
  const { canEdit } = usePermit();
  const toggle = useAction(setProductActive);
  const save = useAction(saveSectionAssignments);

  const saved = useMemo(() => shownPairs(products), [products]);
  const [edits, setEdits] = useState<AssignmentEdits>(() =>
    restore && canEdit ? pendingEdits(saved, loadDraft<AssignmentEdits>(SECTIONS_DRAFT_KEY) ?? {}) : {},
  );
  // Ticks that differ from the server (edits matching it, e.g. after a save, drop out).
  const pending = useMemo(() => pendingEdits(saved, edits), [saved, edits]);
  const changeCount = Object.keys(pending).length;

  useEffect(() => {
    if (!restore || !canEdit) return;
    if (changeCount > 0) saveDraft(SECTIONS_DRAFT_KEY, pending);
    else clearDraft(SECTIONS_DRAFT_KEY);
  }, [restore, canEdit, pending, changeCount]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? products.filter((p) => p.productName.toLowerCase().includes(q) || p.unit.toLowerCase().includes(q)) : products;
  }, [products, query]);
  // What a column's tick-all box acts on: listed products that are active (inactive ones are hidden everywhere).
  const listedActive = useMemo(() => visible.filter((p) => p.isActive), [visible]);

  const isShown = (sectionId: string, productId: string) => {
    const key = pairKey(sectionId, productId);
    return pending[key] ?? saved.has(key);
  };
  const setShown = (sectionId: string, ids: string[], shown: boolean) =>
    setEdits((e) => ({ ...e, ...Object.fromEntries(ids.map((id) => [pairKey(sectionId, id), shown])) }));

  async function submit() {
    if (await save.run({ changes: toChanges(pending) })) setEdits({});
  }

  return (
    <div className="rounded-2xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3 sm:p-4">
        <h2 className="font-semibold">All products</h2>
        <div className="relative w-full sm:w-64">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="h-9 pl-8" aria-label="Search products" />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" style={{ minWidth: 460 + sections.length * 64 }}>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="sticky left-0 z-10 w-[40vw] bg-card px-3 py-2.5 text-left font-medium sm:w-auto sm:px-4">Product</th>
              <th className="px-3 py-2.5 text-left font-medium">Unit</th>
              <th className="px-3 py-2.5 text-left font-medium">Category</th>
              {sections.map((s) => (
                <SectionHeader
                  key={s.id}
                  section={s}
                  shownCount={products.filter((p) => isShown(s.id, p.id)).length}
                  visibleShown={listedActive.filter((p) => isShown(s.id, p.id)).length}
                  visibleCount={listedActive.length}
                  onSetAll={(shown) =>
                    setShown(
                      s.id,
                      listedActive.map((p) => p.id),
                      shown,
                    )
                  }
                />
              ))}
              <th className="px-3 py-2.5 text-left font-medium">Active</th>
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {visible.map((p) => {
              const nowhere = p.isActive && sections.every((s) => !isShown(s.id, p.id));
              return (
                <tr key={p.id} className={p.isActive ? undefined : "text-muted-foreground"}>
                  <td className="sticky left-0 z-10 w-[40vw] bg-card px-3 py-2 break-words sm:w-auto sm:px-4">
                    <span className="font-medium">{p.productName}</span>
                    {nowhere && <span className="block text-xs text-warning">Not counted in any section</span>}
                  </td>
                  <td className="px-3 py-2">{p.unit || <span className="text-muted-foreground">—</span>}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {p.category ?? (
                      // Not on the Stock Closing Sheet until it has a category (Categories tab).
                      <span className={p.isActive ? "text-warning" : "text-muted-foreground"}>No category</span>
                    )}
                  </td>
                  {sections.map((s) => {
                    const key = pairKey(s.id, p.id);
                    return (
                      <td key={s.id} className="px-1 py-1 text-center">
                        <label
                          className={cn(
                            "inline-grid size-10 cursor-pointer place-items-center rounded-lg hover:bg-muted",
                            key in pending && "bg-warning/15 ring-1 ring-warning/50 hover:bg-warning/20",
                          )}
                        >
                          <input
                            type="checkbox"
                            className={checkboxClass}
                            checked={isShown(s.id, p.id)}
                            disabled={!canEdit || save.pending}
                            onChange={(e) => setShown(s.id, [p.id], e.target.checked)}
                            aria-label={`${p.productName} in ${s.name}`}
                          />
                        </label>
                      </td>
                    );
                  })}
                  <td className="px-3 py-2">
                    <Switch
                      checked={p.isActive}
                      disabled={!canEdit}
                      onCheckedChange={() => setToggling(p)}
                      aria-label={`${p.isActive ? "Deactivate" : "Activate"} ${p.productName}`}
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <EditOnly>
                      <Button variant="ghost" size="sm" onClick={() => setEditing(p)}>
                        <Pencil /> Edit
                      </Button>
                    </EditOnly>
                  </td>
                </tr>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={sections.length + 4} className="p-8 text-center text-muted-foreground">
                  {products.length === 0 ? "No products yet. Create the first one." : "No matching products."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {changeCount > 0 && (
        <div
          className="sticky bottom-(--work-bar) z-20 flex flex-wrap items-center justify-between gap-2 rounded-b-2xl border-t bg-card/95 px-3 py-2.5 backdrop-blur sm:px-4"
          role="status"
        >
          <p className="text-sm text-warning">
            {changeCount} unsaved change{changeCount === 1 ? "" : "s"}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" size="lg" onClick={() => setEdits({})} disabled={save.pending}>
              <Undo2 /> Discard
            </Button>
            <Button size="lg" onClick={submit} disabled={save.pending}>
              {save.pending ? <Loader2 className="animate-spin" /> : <Save />} Save
            </Button>
          </div>
        </div>
      )}

      <ProductFormDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        sections={sections}
        units={units}
        product={editing ?? undefined}
      />

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(open) => !open && setToggling(null)}
        title={toggling?.isActive ? "Deactivate product?" : "Activate product?"}
        description={
          toggling?.isActive
            ? `“${toggling?.productName}” is removed from all section counts. History is kept.`
            : `“${toggling?.productName}” returns to its sections.`
        }
        confirmLabel={toggling?.isActive ? "Deactivate" : "Activate"}
        destructive={toggling?.isActive}
        pending={toggle.pending}
        onConfirm={async () => {
          if (toggling && (await toggle.run({ id: toggling.id, isActive: !toggling.isActive }))) setToggling(null);
        }}
      />
    </div>
  );
}

/** Column header: section name, how many products it counts, and a tick-all box for the listed active products. */
function SectionHeader({
  section,
  shownCount,
  visibleShown,
  visibleCount,
  onSetAll,
}: {
  section: SectionInfo;
  shownCount: number;
  visibleShown: number;
  visibleCount: number;
  onSetAll: (shown: boolean) => void;
}) {
  const { canEdit } = usePermit();
  const all = visibleCount > 0 && visibleShown === visibleCount;
  const some = visibleShown > 0 && !all;
  return (
    <th className="px-1 py-2 text-center font-medium">
      <label className="inline-flex cursor-pointer flex-col items-center gap-1">
        <span className="text-foreground">{section.name}</span>
        <span className="tabular-nums">{shownCount}</span>
        <input
          type="checkbox"
          className={checkboxClass}
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = some;
          }}
          disabled={!canEdit || visibleCount === 0}
          onChange={() => onSetAll(!all)}
          aria-label={`${all ? "Untick" : "Tick"} all listed products in ${section.name}`}
        />
      </label>
    </th>
  );
}
