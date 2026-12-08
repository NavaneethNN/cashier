"use client";

import { useMemo, useState } from "react";
import { Pencil, Search } from "lucide-react";
import { setProductActive } from "@/actions/products";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAction } from "@/hooks/use-action";
import { ProductFormDialog } from "./product-dialogs";
import type { ProductRow, SectionInfo } from "./types";

export function CatalogTable({ products, sections, units }: { products: ProductRow[]; sections: SectionInfo[]; units: string[] }) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [toggling, setToggling] = useState<ProductRow | null>(null);
  const toggle = useAction(setProductActive);
  const sectionName = useMemo(() => new Map(sections.map((s) => [s.id, s.name])), [sections]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? products.filter((p) => p.productName.toLowerCase().includes(q) || p.unit.toLowerCase().includes(q)) : products;
  }, [products, query]);

  return (
    <div className="rounded-2xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3 sm:p-4">
        <div>
          <h2 className="font-semibold">All products</h2>
          <p className="text-xs text-muted-foreground">Deactivated products are hidden from every section; history is kept.</p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="h-9 pl-8" aria-label="Search products" />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2.5 text-left font-medium">Product</th>
              <th className="px-4 py-2.5 text-left font-medium">Unit</th>
              <th className="px-4 py-2.5 text-left font-medium">Sections</th>
              <th className="px-4 py-2.5 text-left font-medium">Active</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {visible.map((p) => (
              <tr key={p.id} className={p.isActive ? undefined : "text-muted-foreground"}>
                <td className="px-4 py-2.5 font-medium">{p.productName}</td>
                <td className="px-4 py-2.5">{p.unit || <span className="text-muted-foreground">—</span>}</td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {p.sectionIds.length === 0 ? (
                      <span className="text-xs text-muted-foreground">Unassigned</span>
                    ) : (
                      sections
                        .filter((s) => p.sectionIds.includes(s.id))
                        .map((s) => (
                          <Badge key={s.id} variant="secondary">
                            {sectionName.get(s.id)}
                          </Badge>
                        ))
                    )}
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <Switch
                    checked={p.isActive}
                    onCheckedChange={() => setToggling(p)}
                    aria-label={`${p.isActive ? "Deactivate" : "Activate"} ${p.productName}`}
                  />
                </td>
                <td className="px-4 py-2.5 text-right">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(p)}>
                    <Pencil /> Edit
                  </Button>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={5} className="p-8 text-center text-muted-foreground">
                  {products.length === 0 ? "No products yet. Create the first one." : "No matching products."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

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
            ? `“${toggling?.productName}” will be hidden from all section counts from the next opening. Past records are kept.`
            : `“${toggling?.productName}” will appear again in the sections it is assigned to.`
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
