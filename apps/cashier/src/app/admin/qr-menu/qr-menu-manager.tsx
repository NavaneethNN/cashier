"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { cn } from "cn";
import { moveQrCategory, type QrItemInput, saveQrCategory, saveQrMenuItem, setQrCategoryActive, setQrItemActive, setQrItemAvailable } from "@/actions/qr-setup";
import { Field } from "@kg/ui/field";
import { EditOnly, usePermit } from "@/components/permit";
import { Badge } from "@kg/ui/badge";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Input } from "@kg/ui/input";
import { NativeSelect } from "@kg/ui/native-select";
import { Switch } from "@kg/ui/switch";
import { Textarea } from "@kg/ui/textarea";
import { MenuPhoto, MenuPhotoField } from "@/components/qr/menu-photo";
import { useAction } from "@/hooks/use-action";
import { discardFormDraft, useFormDraft, useReopenDraft } from "@/hooks/use-form-draft";
import { formatRupees } from "@kg/core/cash";
import type { QrCategory, QrMenuItem } from "@/lib/data/qr";
import { formatQuantity } from "@kg/core/quantity";

type Option = { id: string; name: string };
type Product = { id: string; name: string; unit: string };

const ITEM_DRAFT = "qr-item";

export function QrMenuManager({
  categories,
  items,
  products,
  sections,
}: {
  categories: QrCategory[];
  items: QrMenuItem[];
  products: Product[];
  sections: Option[];
}) {
  const [picked, setPicked] = useState<QrMenuItem | "new" | null>(null);
  const { canEdit } = usePermit();
  // An item left half typed (a reload, Back) opens again.
  const left = useReopenDraft(ITEM_DRAFT);
  const editingItem =
    picked ?? (!canEdit || left === null || categories.length === 0 ? null : left === "new" ? "new" : (items.find((i) => i.id === left) ?? null));
  const setEditingItem = setPicked;
  const [editingCategory, setEditingCategory] = useState<QrCategory | "new" | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const archivedCount = items.filter((i) => !i.isActive).length;
  const madeIn = (i: QrMenuItem) => sections.filter((s) => i.sectionIds.includes(s.id)).map((s) => s.name);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {items.filter((i) => i.isActive).length} items in {categories.length} {categories.length === 1 ? "category" : "categories"}. Prices are set here.
        </p>
        <EditOnly>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setEditingCategory("new")} data-testid="qr-category-add">
              <Plus /> Category
            </Button>
            <Button onClick={() => setEditingItem("new")} disabled={categories.length === 0} data-testid="qr-item-add">
              <Plus /> Menu item
            </Button>
          </div>
        </EditOnly>
      </div>

      {categories.length === 0 && (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          Add a category first, such as Popcorn or Beverages, then its menu items.
        </p>
      )}

      {categories.map((c, n) => {
        const list = items.filter((i) => i.categoryId === c.id && (showArchived || i.isActive));
        return (
          <section key={c.id} className={cn("space-y-2", !c.isActive && "opacity-75")} data-testid={`qr-category-${c.name}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">{c.name}</h2>
              {!c.isActive && <Badge variant="secondary">Hidden from guests</Badge>}
              <EditOnly>
                <CategoryControls category={c} first={n === 0} last={n === categories.length - 1} onEdit={() => setEditingCategory(c)} />
              </EditOnly>
            </div>
            {list.length === 0 ? (
              <p className="text-sm text-muted-foreground">No items yet.</p>
            ) : (
              <ul className="grid gap-2 md:grid-cols-2">
                {list.map((i) => (
                  <ItemCard key={i.id} item={i} madeIn={madeIn(i)} onEdit={() => setEditingItem(i)} />
                ))}
              </ul>
            )}
          </section>
        );
      })}

      {archivedCount > 0 && (
        <Button variant="ghost" size="sm" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? "Hide archived items" : `Show ${archivedCount} archived ${archivedCount === 1 ? "item" : "items"}`}
        </Button>
      )}

      <Dialog
        open={editingItem !== null}
        onOpenChange={(o) => {
          if (o) return;
          discardFormDraft(ITEM_DRAFT);
          setEditingItem(null);
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          {editingItem !== null && (
            <ItemForm
              key={editingItem === "new" ? "new" : editingItem.id}
              item={editingItem === "new" ? null : editingItem}
              categories={categories}
              products={products}
              sections={sections}
              onClose={() => setEditingItem(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={editingCategory !== null} onOpenChange={(o) => !o && setEditingCategory(null)}>
        <DialogContent className="sm:max-w-sm">
          {editingCategory !== null && <CategoryForm category={editingCategory === "new" ? null : editingCategory} onClose={() => setEditingCategory(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CategoryControls({ category: c, first, last, onEdit }: { category: QrCategory; first: boolean; last: boolean; onEdit: () => void }) {
  const move = useAction(moveQrCategory);
  const active = useAction(setQrCategoryActive);
  return (
    <div className="ml-auto flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${c.name} up`}
        disabled={first || move.pending}
        onClick={() => move.run({ id: c.id, direction: "up" })}
      >
        <ArrowUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${c.name} down`}
        disabled={last || move.pending}
        onClick={() => move.run({ id: c.id, direction: "down" })}
      >
        <ArrowDown />
      </Button>
      <Button variant="ghost" size="sm" onClick={onEdit}>
        <Pencil /> Rename
      </Button>
      <Button variant="ghost" size="sm" disabled={active.pending} onClick={() => active.run({ id: c.id, active: !c.isActive })}>
        {c.isActive ? <EyeOff /> : <Eye />} {c.isActive ? "Hide" : "Show"}
      </Button>
    </div>
  );
}

function ItemCard({ item: i, madeIn, onEdit }: { item: QrMenuItem; madeIn: string[]; onEdit: () => void }) {
  const available = useAction(setQrItemAvailable);
  const archive = useAction(setQrItemActive);
  const { canEdit } = usePermit();
  return (
    <li className={cn("rounded-2xl border bg-card p-3", !i.isActive && "opacity-70")} data-testid={`qr-item-${i.name}`}>
      <div className="flex items-start gap-3">
        <span
          className={cn("mt-1 flex size-4 shrink-0 items-center justify-center rounded-sm border-2", i.isVeg ? "border-green-600" : "border-red-600")}
          aria-label={i.isVeg ? "Veg" : "Non-veg"}
        >
          <span className={cn("size-1.5 rounded-full", i.isVeg ? "bg-green-600" : "bg-red-600")} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {i.name}
            {!i.isActive && <Badge variant="secondary">Archived</Badge>}
            {i.isActive && !i.isAvailable && <Badge variant="destructive">Sold out</Badge>}
          </p>
          <p className="text-sm tabular-nums">
            {i.sizes.length ? i.sizes.map((z) => `${z.name} ${formatRupees(z.pricePaise)}`).join(" · ") : formatRupees(i.pricePaise)}
          </p>
          {i.description && <p className="text-xs text-muted-foreground">{i.description}</p>}
          <p className="mt-1 text-xs text-muted-foreground">
            {i.products.length
              ? `Uses ${i.products.map((p) => `${formatQuantity(p.quantity)} ${p.unit} ${p.productName}`).join(", ")}`
              : "Not linked to a stock product yet"}
            {` · Made in ${madeIn.length ? madeIn.join(", ") : "every section"}`}
            {i.dailyLimit !== null ? ` · ${i.dailyLimit} a day` : ""}
          </p>
        </div>
        {i.photoId && <MenuPhoto id={i.photoId} name={i.name} className="size-16 shrink-0 rounded-xl object-cover" />}
      </div>
      {i.isActive && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
          <label className="mr-auto flex items-center gap-2 text-sm">
            <Switch
              checked={i.isAvailable}
              disabled={!canEdit || available.pending}
              aria-label={`${i.name} available`}
              onCheckedChange={(on) => available.run({ id: i.id, available: on })}
            />
            {i.isAvailable ? "Available" : "Sold out"}
          </label>
          <EditOnly>
            <Button variant="ghost" size="sm" onClick={onEdit}>
              <Pencil /> Edit
            </Button>
            <Button variant="ghost" size="sm" disabled={archive.pending} onClick={() => archive.run({ id: i.id, active: false })}>
              <Archive /> Archive
            </Button>
          </EditOnly>
        </div>
      )}
      {!i.isActive && (
        <EditOnly>
          <div className="mt-2 border-t pt-2">
            <Button variant="ghost" size="sm" disabled={archive.pending} onClick={() => archive.run({ id: i.id, active: true })}>
              <ArchiveRestore /> Restore
            </Button>
          </div>
        </EditOnly>
      )}
    </li>
  );
}

function CategoryForm({ category, onClose }: { category: QrCategory | null; onClose: () => void }) {
  const [name, setName] = useState(category?.name ?? "");
  const action = useAction(saveQrCategory);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run({ id: category?.id, name })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>{category ? "Rename category" : "Add category"}</DialogTitle>
        <DialogDescription>Guests see the menu in these groups.</DialogDescription>
      </DialogHeader>
      <Field label="Name" error={action.fieldErrors.name}>
        <Input value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} placeholder="Popcorn" data-testid="qr-category-name" />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={action.pending} data-testid="qr-category-save">
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

const rupeesText = (paise: number) => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

function ItemForm({
  item,
  categories,
  products,
  sections,
  onClose,
}: {
  item: QrMenuItem | null;
  categories: QrCategory[];
  products: Product[];
  sections: Option[];
  onClose: () => void;
}) {
  const [form, setForm, clearFormDraft] = useFormDraft<QrItemInput>(ITEM_DRAFT, item?.id ?? "new", {
    id: item?.id,
    categoryId: item?.categoryId ?? categories[0]?.id ?? "",
    name: item?.name ?? "",
    description: item?.description ?? "",
    price: item ? rupeesText(item.pricePaise) : "",
    isVeg: item?.isVeg ?? true,
    photoId: item?.photoId ?? null,
    sectionIds: item?.sectionIds ?? [],
    sizes:
      item?.sizes.map((z) => ({ id: z.id, name: z.name, price: rupeesText(z.pricePaise), stockFactor: formatQuantity(z.stockFactor).replace(/,/g, "") })) ?? [],
    dailyLimit: item?.dailyLimit === null || item?.dailyLimit === undefined ? "" : String(item.dailyLimit),
    products: item?.products.map((p) => ({ productId: p.productId, quantity: formatQuantity(p.quantity).replace(/,/g, "") })) ?? [],
  });
  const action = useAction(saveQrMenuItem);
  const e = action.fieldErrors;
  const set = <K extends keyof QrItemInput>(key: K, value: QrItemInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const close = () => {
    clearFormDraft();
    onClose();
  };
  const setSize = (n: number, patch: Partial<QrItemInput["sizes"][number]>) =>
    set(
      "sizes",
      form.sizes.map((z, k) => (k === n ? { ...z, ...patch } : z)),
    );
  const addSize = () =>
    set("sizes", [
      ...form.sizes,
      ...(form.sizes.length ? [""] : ["Regular", "Large"]).map((name, n) => ({
        name,
        price: n === 0 && form.sizes.length === 0 ? form.price : "",
        stockFactor: "1",
      })),
    ]);
  const unused = products.filter((p) => !form.products.some((l) => l.productId === p.id));
  return (
    <form
      className="grid gap-4"
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (await action.run(form)) close();
      }}
    >
      <DialogHeader>
        <DialogTitle>{item ? `Edit ${item.name}` : "Add menu item"}</DialogTitle>
        <DialogDescription>
          Guests see the name, price and description. Link the stock products it uses so the QR sales report can show what was used.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" error={e.name} className="sm:col-span-2">
          <Input
            value={form.name}
            maxLength={80}
            onChange={(ev) => set("name", ev.target.value)}
            placeholder="Salted popcorn (large)"
            data-testid="qr-item-name"
          />
        </Field>
        <Field label="Category" error={e.categoryId} className="content-start">
          <NativeSelect value={form.categoryId} onChange={(ev) => set("categoryId", ev.target.value)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Price (₹)" hint={form.sizes.length ? "Each size has its own price below" : undefined} error={e.price}>
          <Input
            value={form.sizes.length ? "" : form.price}
            disabled={form.sizes.length > 0}
            inputMode="decimal"
            onChange={(ev) => set("price", ev.target.value)}
            placeholder={form.sizes.length ? "By size" : "250"}
            data-testid="qr-item-price"
          />
        </Field>
        <fieldset className="space-y-2 sm:col-span-2" data-testid="qr-item-sections">
          <legend className="mb-1 text-sm font-medium">Made in</legend>
          <div className="flex flex-wrap gap-2">
            {sections.map((x) => {
              const on = form.sectionIds.includes(x.id);
              return (
                <label
                  key={x.id}
                  className={cn("flex h-9 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm", on && "border-primary bg-primary/10")}
                >
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={on}
                    onChange={() => set("sectionIds", on ? form.sectionIds.filter((id) => id !== x.id) : [...form.sectionIds, x.id])}
                  />
                  {x.name}
                </label>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {form.sectionIds.length === 0
              ? "None ticked: every section makes it, so it goes to the section serving the guest's seat."
              : form.sectionIds.length === 1
                ? "Always goes to this section, wherever the guest sits."
                : "Goes to the section serving the guest's seat if it is ticked, else to another ticked one."}
          </p>
        </fieldset>
        <Field label="Daily limit (optional)" hint="Shows as sold out once this many are ordered by QR in a day" error={e.dailyLimit}>
          <Input
            value={form.dailyLimit ?? ""}
            inputMode="numeric"
            maxLength={5}
            onChange={(ev) => set("dailyLimit", ev.target.value)}
            placeholder="No limit"
            data-testid="qr-item-limit"
          />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <Switch checked={form.isVeg} onCheckedChange={(on) => set("isVeg", on)} aria-label="Vegetarian" />
          {form.isVeg ? "Vegetarian" : "Non-vegetarian"}
        </label>
        <Field label="Description (optional)" error={e.description} className="sm:col-span-2">
          <Textarea value={form.description} maxLength={200} rows={2} onChange={(ev) => set("description", ev.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <MenuPhotoField value={form.photoId} name={form.name} onChange={(id) => set("photoId", id)} />
        </div>
      </div>

      <div className="space-y-2" data-testid="qr-item-sizes">
        <p className="text-sm font-medium">Sizes (optional)</p>
        {form.sizes.length === 0 && (
          <p className="text-xs text-muted-foreground">For an item sold in sizes, such as Regular and Large, each with its own price.</p>
        )}
        {form.sizes.map((z, n) => (
          <div key={z.id ?? `new-${n}`} className="flex items-start gap-2">
            <Field
              label={n === 0 ? "Size" : <span className="sr-only">Size {n + 1}</span>}
              error={e[`sizes.${n}`] ?? e[`sizes.${n}.name`]}
              className="min-w-0 flex-1"
            >
              <Input value={z.name} maxLength={30} onChange={(ev) => setSize(n, { name: ev.target.value })} data-testid={`qr-size-name-${n}`} />
            </Field>
            <Field label={n === 0 ? "Price (₹)" : <span className="sr-only">Price of size {n + 1}</span>} error={e[`sizes.${n}.price`]} className="w-24">
              <Input value={z.price} inputMode="decimal" onChange={(ev) => setSize(n, { price: ev.target.value })} data-testid={`qr-size-price-${n}`} />
            </Field>
            <Field
              label={n === 0 ? "Stock ×" : <span className="sr-only">Stock multiplier of size {n + 1}</span>}
              error={e[`sizes.${n}.stock`]}
              className="w-16"
            >
              <Input value={z.stockFactor} inputMode="decimal" onChange={(ev) => setSize(n, { stockFactor: ev.target.value })} />
            </Field>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className={n === 0 ? "mt-7" : "mt-1"}
              aria-label={`Remove ${z.name || `size ${n + 1}`}`}
              onClick={() =>
                set(
                  "sizes",
                  form.sizes.filter((_, k) => k !== n),
                )
              }
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {form.sizes.length > 0 && <p className="text-xs text-muted-foreground">Stock ×: how many times the products below one of this size uses.</p>}
        {form.sizes.length < 8 && (
          <Button type="button" variant="outline" size="sm" onClick={addSize} data-testid="qr-size-add">
            <Plus /> {form.sizes.length ? "Add a size" : "Sell in sizes"}
          </Button>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Stock products used</p>
        {form.products.length === 0 && <p className="text-xs text-muted-foreground">None yet. A combo uses several.</p>}
        {form.products.map((l, n) => {
          const p = products.find((x) => x.id === l.productId);
          return (
            <div key={l.productId} className="flex items-start gap-2">
              <span className="min-w-0 flex-1 truncate pt-2 text-sm">{p?.name ?? "Product no longer active"}</span>
              <Field label={<span className="sr-only">Quantity of {p?.name}</span>} error={e[`products.${n}`]} className="w-28">
                <Input
                  value={l.quantity}
                  inputMode="decimal"
                  onChange={(ev) =>
                    set(
                      "products",
                      form.products.map((x, k) => (k === n ? { ...x, quantity: ev.target.value } : x)),
                    )
                  }
                />
              </Field>
              <span className="w-10 pt-2 text-xs text-muted-foreground">{p?.unit}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="mt-1"
                aria-label={`Remove ${p?.name}`}
                onClick={() =>
                  set(
                    "products",
                    form.products.filter((_, k) => k !== n),
                  )
                }
              >
                <Trash2 />
              </Button>
            </div>
          );
        })}
        {form.products.length < 10 && unused.length > 0 && (
          <NativeSelect
            value=""
            aria-label="Add a stock product"
            onChange={(ev) => ev.target.value && set("products", [...form.products, { productId: ev.target.value, quantity: "1" }])}
          >
            <option value="">Add a stock product…</option>
            {unused.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.unit})
              </option>
            ))}
          </NativeSelect>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={action.pending} data-testid="qr-item-save">
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
