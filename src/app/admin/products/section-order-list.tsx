"use client";

import { useState } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@/lib/dnd-modifiers";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, ListPlus, Loader2, PackageOpen, Save, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { saveSectionOrder, unassignProduct } from "@/actions/products";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EditOnly, usePermit } from "@/components/permit";
import { Button } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { AssignDialog } from "./product-dialogs";
import type { Assignment, ProductRow, SectionInfo } from "./types";

type Props = {
  section: SectionInfo;
  items: Assignment[];
  allProducts: ProductRow[];
  /** Opens the grid for showing or hiding many products at once. */
  onShowHide: () => void;
};

export function SectionOrderList({ section, items, allProducts, onShowHide }: Props) {
  const [order, setOrder] = useState(items);
  const [assigning, setAssigning] = useState(false);
  const [removing, setRemoving] = useState<Assignment | null>(null);
  const { canEdit } = usePermit();
  const save = useAction(saveSectionOrder);
  const remove = useAction(unassignProduct);

  const dirty = order.some((item, i) => item.productId !== items[i]?.productId);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    setOrder((list) => {
      const from = list.findIndex((i) => i.productId === active.id);
      const to = list.findIndex((i) => i.productId === over.id);
      return arrayMove(list, from, to);
    });
  }

  function move(index: number, delta: number) {
    const to = index + delta;
    if (to < 0 || to >= order.length) return;
    setOrder((list) => arrayMove(list, index, to));
  }

  return (
    <div className="rounded-2xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3 sm:p-4">
        <div>
          <h2 className="font-semibold">{section.name} — display order</h2>
          <p className="text-xs">
            <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={onShowHide}>
              {canEdit ? "Manage products" : "All products"}
            </button>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {dirty && (
            <>
              <Button variant="ghost" size="lg" onClick={() => setOrder(items)} disabled={save.pending}>
                <Undo2 /> Discard
              </Button>
              <Button
                size="lg"
                disabled={save.pending}
                onClick={() => save.run({ sectionId: section.id, productIds: order.map((i) => i.productId) })}
              >
                {save.pending ? <Loader2 className="animate-spin" /> : <Save />} Save order
              </Button>
            </>
          )}
          <EditOnly>
            <Button variant="outline" size="lg" onClick={() => setAssigning(true)}>
              <ListPlus /> Add products
            </Button>
          </EditOnly>
        </div>
      </div>

      {dirty && (
        <p className="border-b bg-warning/10 px-4 py-2 text-xs text-warning" role="status">
          You have unsaved order changes.
        </p>
      )}

      {order.length === 0 ? (
        <div className="flex flex-col items-center gap-2 p-10 text-center">
          <PackageOpen className="size-8 text-muted-foreground" />
          <p className="font-medium">No products in {section.name}</p>
          <EditOnly>
            <p className="text-sm text-muted-foreground">Use “Add products” or create a new product.</p>
          </EditOnly>
        </div>
      ) : (
        <DndContext
          id={`dnd-${section.id}`}
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToVerticalAxis]}
          onDragEnd={onDragEnd}
        >
          <SortableContext items={order.map((i) => i.productId)} strategy={verticalListSortingStrategy}>
            <ol className="divide-y">
              {order.map((item, index) => (
                <SortableRow
                  key={item.productId}
                  item={item}
                  index={index}
                  last={index === order.length - 1}
                  onMove={move}
                  onRemove={() => setRemoving(item)}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      <AssignDialog
        open={assigning}
        onOpenChange={setAssigning}
        section={section}
        candidates={allProducts.filter((p) => !order.some((o) => o.productId === p.id))}
      />

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove from ${section.name}?`}
        description={
          <>
            <strong className="text-foreground">{removing?.productName}</strong> is removed from {section.name} counts. History is kept.
          </>
        }
        confirmLabel="Remove"
        destructive
        pending={remove.pending}
        onConfirm={async () => {
          if (removing && (await remove.run({ sectionId: section.id, productId: removing.productId }))) setRemoving(null);
        }}
      />
    </div>
  );
}

function SortableRow({
  item,
  index,
  last,
  onMove,
  onRemove,
}: {
  item: Assignment;
  index: number;
  last: boolean;
  onMove: (index: number, delta: number) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.productId,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-center gap-2 bg-card px-2 py-2 sm:px-3",
        isDragging && "relative z-10 rounded-lg shadow-lg ring-1 ring-primary/50",
      )}
    >
      <EditOnly><button
        ref={setActivatorNodeRef}
        type="button"
        className="grid size-9 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing"
        aria-label={`Drag to reorder ${item.productName}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button></EditOnly>
      <span className="w-7 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{index + 1}</span>
      <div className="min-w-0 flex-1">
        <p className={cn("truncate font-medium", !item.productActive && "text-muted-foreground line-through")}>
          {item.productName}
        </p>
        <p className="text-xs text-muted-foreground">
          {[item.unit, !item.productActive && "inactive (hidden from staff)"].filter(Boolean).join(" · ")}
        </p>
      </div>
      <EditOnly><div className="flex shrink-0 items-center">
        <Button variant="ghost" size="icon-lg" disabled={index === 0} onClick={() => onMove(index, -1)} aria-label={`Move ${item.productName} up`}>
          <ArrowUp />
        </Button>
        <Button variant="ghost" size="icon-lg" disabled={last} onClick={() => onMove(index, 1)} aria-label={`Move ${item.productName} down`}>
          <ArrowDown />
        </Button>
        <Button variant="ghost" size="icon-lg" onClick={onRemove} aria-label={`Remove ${item.productName} from section`}>
          <X className="text-destructive" />
        </Button>
      </div></EditOnly>
    </li>
  );
}
