"use client";

import { useId, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, CircleAlert, FolderPlus, Loader2, Pencil, Search, Tags, Trash2, X } from "lucide-react";
import { cn } from "cn";
import {
  createCategory,
  deleteCategory,
  renameCategory,
  saveCategoryOrder,
  saveCategoryProducts,
  setProductCategory,
} from "@/actions/categories";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { usePermit } from "@/components/permit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { CATEGORY_NAME_MAX } from "@/lib/constants";
import type { BoardProduct, CategoryBoard } from "@/lib/data/catalog";

const NONE = "__none__";

/**
 * Product categories: the Stock Closing Sheet lists its products under these, in this order.
 * Add, rename, reorder and delete (an empty one) categories; move each product into a category
 * or out of every category (then it is not on the Stock Closing Sheet). Every change saves at
 * once. Used by Admin → Products → Categories and the store person's Categories page.
 */
/** `canEdit`: given by the Products page (categories follow Stock Closing, not Products); elsewhere the page's own permission. */
export function CategoryManager({ board, canEdit: given }: { board: CategoryBoard; canEdit?: boolean }) {
  const permit = usePermit();
  const canEdit = given ?? permit.canEdit;
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const order = useAction(saveCategoryOrder);
  const productOrder = useAction(saveCategoryProducts);
  const move = useAction(setProductCategory);
  const remove = useAction(deleteCategory);
  const busy = order.pending || productOrder.pending || move.pending;

  const q = query.trim().toLowerCase();
  const matches = (p: BoardProduct) => !q || p.name.toLowerCase().includes(q);
  const activeUncategorised = board.uncategorised.filter((p) => p.isActive);
  const inactiveUncategorised = board.uncategorised.filter((p) => !p.isActive);
  const options = useMemo(() => board.categories.map((c) => ({ id: c.id, name: c.name })), [board.categories]);

  function moveCategory(index: number, delta: number) {
    const ids = board.categories.map((c) => c.id);
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    void order.run({ ids });
  }

  function moveProduct(categoryId: string, list: BoardProduct[], index: number, delta: number) {
    const ids = list.map((p) => p.id);
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    void productOrder.run({ categoryId, productIds: ids });
  }

  const setCategory = (productId: string, value: string) => void move.run({ productIds: [productId], categoryId: value === NONE ? null : value });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-3 sm:p-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold">
            <Tags className="size-4 text-primary" aria-hidden /> Product categories
          </h2>
          <p className="text-sm text-muted-foreground">
            The Stock Closing sheets and their Excel downloads list products under these categories, in this order. A product
            with no category is not on the Stock Closing Sheet.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a product"
              aria-label="Find a product"
              className="h-10 pl-8"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          {canEdit && (
            <Button size="lg" onClick={() => setCreating(true)}>
              <FolderPlus /> New category
            </Button>
          )}
        </div>
      </div>

      {activeUncategorised.length > 0 && (
        <section className="rounded-2xl border border-warning/40 bg-warning/5" aria-labelledby="no-category">
          <div className="flex items-start gap-2 border-b border-warning/30 p-3 sm:p-4">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <div>
              <h3 id="no-category" className="font-semibold">
                {activeUncategorised.length} product{activeUncategorised.length === 1 ? " has" : "s have"} no category
              </h3>
              <p className="text-sm text-muted-foreground">They are not on the Stock Closing Sheet until they are put in a category.</p>
            </div>
          </div>
          <ul className="divide-y">
            {activeUncategorised.filter(matches).map((p) => (
              <ProductRow key={p.id} product={p} options={options} current={NONE} busy={busy} canEdit={canEdit} onSet={(v) => setCategory(p.id, v)} />
            ))}
          </ul>
        </section>
      )}

      {board.categories.length === 0 && (
        <div className="rounded-2xl border bg-card p-10 text-center">
          <p className="font-medium">No categories yet</p>
          {canEdit && <p className="text-sm text-muted-foreground">Add one with “New category”.</p>}
        </div>
      )}

      {board.categories.map((c, ci) => {
        const shown = c.products.filter(matches);
        if (q && shown.length === 0) return null;
        return (
          <section key={c.id} className="rounded-2xl border bg-card" aria-labelledby={`cat-${c.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3 sm:p-4">
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-xs font-medium tabular-nums">{ci + 1}</span>
                <h3 id={`cat-${c.id}`} className="truncate font-semibold">
                  {c.name}
                </h3>
                <span className="rounded-full bg-muted px-2 text-xs tabular-nums">{c.products.length}</span>
              </div>
              {canEdit && <div className="flex shrink-0 items-center">
                <Button variant="ghost" size="icon-lg" disabled={busy || ci === 0} onClick={() => moveCategory(ci, -1)} aria-label={`Move ${c.name} up`}>
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  disabled={busy || ci === board.categories.length - 1}
                  onClick={() => moveCategory(ci, 1)}
                  aria-label={`Move ${c.name} down`}
                >
                  <ArrowDown />
                </Button>
                <Button variant="ghost" size="icon-lg" onClick={() => setRenaming({ id: c.id, name: c.name })} aria-label={`Rename ${c.name}`}>
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  disabled={c.products.length > 0}
                  title={c.products.length > 0 ? "Move its products to another category first" : undefined}
                  onClick={() => setDeleting({ id: c.id, name: c.name })}
                  aria-label={`Delete ${c.name}`}
                >
                  <Trash2 className={c.products.length > 0 ? undefined : "text-destructive"} />
                </Button>
              </div>}
            </div>
            {c.products.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No products yet.{canEdit && " Move products here with their category list."}</p>
            ) : (
              <ol className="divide-y">
                {shown.map((p) => {
                  const index = c.products.indexOf(p);
                  return (
                    <ProductRow
                      key={p.id}
                      product={p}
                      index={index}
                      options={options}
                      current={c.id}
                      busy={busy}
                      canEdit={canEdit}
                      onSet={(v) => setCategory(p.id, v)}
                      onMove={q || !canEdit ? undefined : (delta) => moveProduct(c.id, c.products, index, delta)}
                      last={index === c.products.length - 1}
                    />
                  );
                })}
              </ol>
            )}
          </section>
        );
      })}

      {inactiveUncategorised.length > 0 && (
        <details className="rounded-2xl border bg-card">
          <summary className="cursor-pointer p-3 text-sm text-muted-foreground sm:p-4">
            {inactiveUncategorised.length} inactive product{inactiveUncategorised.length === 1 ? "" : "s"} with no category
          </summary>
          <ul className="divide-y border-t">
            {inactiveUncategorised.filter(matches).map((p) => (
              <ProductRow key={p.id} product={p} options={options} current={NONE} busy={busy} canEdit={canEdit} onSet={(v) => setCategory(p.id, v)} />
            ))}
          </ul>
        </details>
      )}

      <NameDialog
        open={creating}
        onOpenChange={setCreating}
        title="New category"
        submitLabel="Add category"
        initial=""
        draftKey="category-new"
        action={(name) => createCategory({ name })}
      />
      <NameDialog
        open={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
        title="Rename category"
        submitLabel="Save name"
        initial={renaming?.name ?? ""}
        draftKey={renaming ? `category-rename:${renaming.id}` : "category-rename"}
        action={(name) => renameCategory({ id: renaming!.id, name })}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete “${deleting?.name}”?`}
        description="The category has no products. Deleting it cannot be undone, but you can add it again."
        confirmLabel="Delete"
        destructive
        pending={remove.pending}
        onConfirm={async () => {
          if (deleting && (await remove.run({ id: deleting.id }))) setDeleting(null);
        }}
      />
    </div>
  );
}

function ProductRow({
  product,
  index,
  last,
  options,
  current,
  busy,
  canEdit,
  onSet,
  onMove,
}: {
  product: BoardProduct;
  index?: number;
  last?: boolean;
  options: { id: string; name: string }[];
  current: string;
  busy: boolean;
  canEdit: boolean;
  onSet: (value: string) => void;
  onMove?: (delta: number) => void;
}) {
  const id = useId();
  return (
    <li className="flex flex-wrap items-center gap-2 px-2 py-2 sm:flex-nowrap sm:px-3">
      {index !== undefined && <span className="w-7 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{index + 1}</span>}
      <div className="min-w-0 flex-1">
        <p className={cn("truncate font-medium", !product.isActive && "text-muted-foreground line-through")}>{product.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[product.unit, product.sections.length ? product.sections.join(", ") : "in no section", !product.isActive && "inactive"]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div className="flex w-full shrink-0 items-center gap-1 sm:w-auto">
        <label htmlFor={id} className="sr-only">
          Category of {product.name}
        </label>
        <NativeSelect
          id={id}
          value={current}
          disabled={!canEdit || busy}
          onChange={(e) => onSet(e.target.value)}
          className="min-w-0 flex-1 sm:w-44 sm:flex-none"
        >
          {current === NONE && <option value={NONE}>Choose a category…</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
          {current !== NONE && <option value={NONE}>No category (off the sheet)</option>}
        </NativeSelect>
        {onMove && (
          <>
            <Button variant="ghost" size="icon-lg" disabled={busy || index === 0} onClick={() => onMove(-1)} aria-label={`Move ${product.name} up`}>
              <ArrowUp />
            </Button>
            <Button variant="ghost" size="icon-lg" disabled={busy || last} onClick={() => onMove(1)} aria-label={`Move ${product.name} down`}>
              <ArrowDown />
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

function NameDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  initial,
  draftKey,
  action,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitLabel: string;
  initial: string;
  /** Where the typed name is kept on the device until it is saved or cancelled. */
  draftKey: string;
  action: (name: string) => Promise<{ ok: true; message?: string } | { ok: false; error: string; fieldErrors?: Record<string, string> }>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Remount per open so the form starts from the current name. */}
        {open && (
          <NameForm
            title={title}
            submitLabel={submitLabel}
            initial={initial}
            draftKey={draftKey}
            action={action}
            onDone={() => onOpenChange(false)}
            onCancel={() => {
              clearDraft(draftKey);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  title,
  submitLabel,
  initial,
  draftKey,
  action,
  onDone,
  onCancel,
}: {
  title: string;
  submitLabel: string;
  initial: string;
  draftKey: string;
  action: (name: string) => Promise<{ ok: true; message?: string } | { ok: false; error: string; fieldErrors?: Record<string, string> }>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  // A name typed and not saved comes back (after a reload too), unless the category was renamed meanwhile.
  const [name, setName] = useState(() => loadDraft<string>(draftKey, initial) ?? initial);
  const save = useAction(action);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await save.run(name)) {
          clearDraft(draftKey);
          onDone();
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{title}</DialogDescription>
      </DialogHeader>
      <Field label="Category name" htmlFor={`${id}-name`} error={save.fieldErrors.name}>
        <Input
          id={`${id}-name`}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (e.target.value === initial) clearDraft(draftKey);
            else saveDraft(draftKey, e.target.value, initial);
          }}
          maxLength={CATEGORY_NAME_MAX}
          placeholder="e.g. Beverages"
          required
          autoFocus
          className="h-10"
        />
      </Field>
      <DialogFooter>
        <Button type="button" variant="ghost" size="lg" onClick={onCancel} disabled={save.pending}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={save.pending}>
          {save.pending && <Loader2 className="animate-spin" />} {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
