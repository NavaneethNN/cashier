"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { CategoryManager } from "@/components/category-manager";
import type { CategoryBoard } from "@/lib/data/catalog";
import { EditOnly } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kg/ui/tabs";
import { useHasDraft } from "@/lib/drafts";
import { CatalogTable, SECTIONS_DRAFT_KEY } from "./catalog-table";
import { ProductFormDialog } from "./product-dialogs";
import { SectionOrderList } from "./section-order-list";
import type { Assignment, ProductRow, SectionInfo } from "./types";

type Props = {
  sections: SectionInfo[];
  products: ProductRow[];
  assignments: Assignment[];
  units: string[];
  board: CategoryBoard;
  initialTab: string;
  /** The Categories tab follows Stock Closing: hidden, to look at, or to change. */
  categories: "none" | "read" | "edit";
};

export function ProductManager({ sections, products, assignments, units, board, initialTab, categories }: Props) {
  const [tab, setTab] = useState(initialTab);
  const [creating, setCreating] = useState(false);
  const unsavedTicks = useHasDraft(SECTIONS_DRAFT_KEY);

  const bySection = useMemo(() => {
    const map = new Map<string, Assignment[]>(sections.map((s) => [s.id, []]));
    for (const a of assignments) map.get(a.sectionId)?.push(a);
    return map;
  }, [sections, assignments]);

  const current = sections.find((s) => s.slug === tab);
  const uncategorised = board.uncategorised.filter((p) => p.isActive).length;

  function changeTab(value: string) {
    setTab(value);
    // Keep the selected tab in the URL so a reload returns here.
    window.history.replaceState(null, "", `?tab=${value}`);
  }

  return (
    <Tabs value={tab} onValueChange={(v) => changeTab(String(v))}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList className="h-10! max-w-full overflow-x-auto">
          {sections.map((s) => (
            <TabsTrigger key={s.id} value={s.slug} className="px-3">
              {s.name}
              <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">{bySection.get(s.id)?.length ?? 0}</span>
            </TabsTrigger>
          ))}
          <TabsTrigger value="all" className="px-3">
            All products
            {unsavedTicks && <span className="size-2 rounded-full bg-warning" aria-label="unsaved changes" />}
            <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">{products.length}</span>
          </TabsTrigger>
          {categories !== "none" && (
            <TabsTrigger value="categories" className="px-3">
              Categories
              {uncategorised > 0 && (
                <span
                  className="rounded-full bg-warning/15 px-1.5 text-[11px] text-warning tabular-nums"
                  aria-label={`${uncategorised} products with no category`}
                >
                  {uncategorised}
                </span>
              )}
            </TabsTrigger>
          )}
        </TabsList>
        <EditOnly>
          <Button size="lg" onClick={() => setCreating(true)}>
            <Plus /> New product
          </Button>
        </EditOnly>
      </div>

      {sections.map((s) => {
        const items = bySection.get(s.id) ?? [];
        return (
          <TabsContent key={s.id} value={s.slug} className="mt-2">
            <SectionOrderList
              // Reset local drag state whenever the server order changes.
              key={items.map((i) => i.productId).join(",")}
              section={s}
              items={items}
              allProducts={products}
              onShowHide={() => changeTab("all")}
            />
          </TabsContent>
        );
      })}

      <TabsContent value="all" className="mt-2">
        <CatalogTable products={products} sections={sections} units={units} />
      </TabsContent>

      {categories !== "none" && (
        <TabsContent value="categories" className="mt-2">
          <CategoryManager board={board} canEdit={categories === "edit"} />
        </TabsContent>
      )}

      <ProductFormDialog
        open={creating}
        onOpenChange={setCreating}
        sections={sections}
        units={units}
        defaultSectionIds={current ? [current.id] : []}
        categories={categories === "edit" ? board.categories : undefined}
      />
    </Tabs>
  );
}
