"use client";

import { useId, useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { assignProducts, createProduct, updateProduct } from "@/actions/products";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { useAction } from "@/hooks/use-action";
import { PRODUCT_NAME_MAX, UNIT_MAX } from "@/lib/constants";
import type { ProductRow, SectionInfo } from "./types";

const checkboxClass = "size-4 shrink-0 rounded border-input accent-[var(--primary)]";

type FormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections: SectionInfo[];
  units: string[];
  defaultSectionIds?: string[];
  /** The product categories, for a new product by someone who may set them (they follow Stock Closing). */
  categories?: { id: string; name: string }[];
  /** Present when editing. */
  product?: ProductRow;
};

/** Create a product (with section assignments) or edit its name/unit. */
export function ProductFormDialog(props: FormProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Remount per open so the form starts fresh. */}
        {props.open && <ProductForm {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function ProductForm({ onOpenChange, sections, units, defaultSectionIds = [], categories, product }: FormProps) {
  const id = useId();
  const editing = Boolean(product);
  const [productName, setName] = useState(product?.productName ?? "");
  const [unit, setUnit] = useState(product?.unit ?? "");
  const [sectionIds, setSectionIds] = useState<string[]>(defaultSectionIds);
  const [position, setPosition] = useState("");
  const [isActive, setActive] = useState(true);
  const [categoryId, setCategoryId] = useState("");
  const create = useAction(createProduct);
  const update = useAction(updateProduct);
  const pending = create.pending || update.pending;
  const errors = editing ? update.fieldErrors : create.fieldErrors;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = product
      ? await update.run({ id: product.id, productName, unit })
      : await create.run({ productName, unit, sectionIds, isActive, position: position ? Number(position) : null, categoryId: categoryId || null });
    if (ok) onOpenChange(false);
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{editing ? "Edit product" : "New product"}</DialogTitle>
        <DialogDescription className="sr-only">{editing ? "Edit product details" : "Create a product"}</DialogDescription>
      </DialogHeader>

      <Field label="Product name" htmlFor={`${id}-name`} error={errors.productName}>
        <Input
          id={`${id}-name`}
          value={productName}
          onChange={(e) => setName(e.target.value)}
          maxLength={PRODUCT_NAME_MAX}
          placeholder="e.g. Coca-Cola 250ml"
          required
          autoFocus
          className="h-10"
        />
      </Field>

      <Field label="Unit of measurement (optional)" htmlFor={`${id}-unit`} error={errors.unit} hint="Leave empty if there is no unit.">
        <Input
          id={`${id}-unit`}
          list={`${id}-units`}
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          maxLength={UNIT_MAX}
          placeholder="e.g. Bottles"
          className="h-10"
        />
        <datalist id={`${id}-units`}>
          {units.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
      </Field>

      {!editing && (
        <>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Sections</legend>
            <div className="grid grid-cols-2 gap-2">
              {sections.map((s) => (
                <label key={s.id} className="flex h-10 items-center gap-2 rounded-lg border px-3 text-sm has-checked:border-primary/50 has-checked:bg-primary/5">
                  <input
                    type="checkbox"
                    className={checkboxClass}
                    checked={sectionIds.includes(s.id)}
                    onChange={(e) =>
                      setSectionIds((ids) => (e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id)))
                    }
                  />
                  {s.name}
                </label>
              ))}
            </div>
          </fieldset>

          {categories && (
            <Field
              label="Category"
              htmlFor={`${id}-category`}
              error={errors.categoryId}
              hint="The Stock Closing Sheet lists the product under it. No category: not on the sheet."
            >
              <NativeSelect id={`${id}-category`} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">No category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}

          <div className="grid grid-cols-2 gap-4">
            <Field label="Display position" htmlFor={`${id}-pos`} error={errors.position} hint="Empty = end of list">
              <Input
                id={`${id}-pos`}
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Last"
                className="h-10"
              />
            </Field>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">Status</span>
              <label className="flex h-10 items-center gap-2 text-sm">
                <Switch checked={isActive} onCheckedChange={setActive} />
                {isActive ? "Active" : "Inactive"}
              </label>
            </div>
          </div>
        </>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={() => onOpenChange(false)} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {editing ? "Save changes" : "Create product"}
        </Button>
      </DialogFooter>
    </form>
  );
}

type AssignProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  section: SectionInfo;
  candidates: ProductRow[];
};

/** Add existing catalogue products to a section (appended to the end of its order). */
export function AssignDialog(props: AssignProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-lg">{props.open && <AssignForm {...props} />}</DialogContent>
    </Dialog>
  );
}

function AssignForm({ onOpenChange, section, candidates }: AssignProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const assign = useAction(assignProducts);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? candidates.filter((p) => p.productName.toLowerCase().includes(q)) : candidates;
  }, [candidates, query]);

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Add products to {section.name}</DialogTitle>
        <DialogDescription>Selected products are added to the end of the list.</DialogDescription>
      </DialogHeader>
      <div className="relative">
        <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products" className="h-10 pl-8" aria-label="Search products" />
      </div>
      <div className="max-h-72 overflow-y-auto rounded-lg border">
        {visible.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {candidates.length === 0 ? "Every product is already in this section." : "No matching products."}
          </p>
        ) : (
          <ul className="divide-y">
            {visible.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/50">
                  <input
                    type="checkbox"
                    className={checkboxClass}
                    checked={selected.includes(p.id)}
                    onChange={(e) => setSelected((ids) => (e.target.checked ? [...ids, p.id] : ids.filter((x) => x !== p.id)))}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.productName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {[p.unit, !p.isActive && "inactive"].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" size="lg" onClick={() => onOpenChange(false)} disabled={assign.pending}>
          Cancel
        </Button>
        <Button
          size="lg"
          disabled={selected.length === 0 || assign.pending}
          onClick={async () => {
            if (await assign.run({ sectionId: section.id, productIds: selected })) onOpenChange(false);
          }}
        >
          {assign.pending && <Loader2 className="animate-spin" />}
          Add {selected.length || ""} product{selected.length === 1 ? "" : "s"}
        </Button>
      </DialogFooter>
    </div>
  );
}
