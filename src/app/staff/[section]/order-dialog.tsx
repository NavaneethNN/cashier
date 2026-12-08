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
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Loader2,
  RotateCcw,
  Save,
} from "lucide-react";
import { cn } from "cn";
import { saveCountOrder } from "@/actions/stock";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAction } from "@/hooks/use-action";
import { usePractice } from "./practice-context";
import { restrictToVerticalAxis } from "@/lib/dnd-modifiers";

type Item = { productId: string; productName: string; unit: string };

/** Lets staff choose the order products appear in one-by-one counting. */
export function OrderDialog({
  sectionId,
  open,
  onOpenChange,
  items,
  isCustom,
}: {
  sectionId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Products in their current counting order. */
  items: Item[];
  isCustom: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(92dvh,800px)] flex-col gap-3 p-4 sm:max-w-lg">
        {/* Remount on open so the list starts from the saved order. */}
        {open && (
          <OrderEditor
            sectionId={sectionId}
            items={items}
            isCustom={isCustom}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function OrderEditor({
  sectionId,
  items,
  isCustom,
  onClose,
}: {
  sectionId: string;
  items: Item[];
  isCustom: boolean;
  onClose: () => void;
}) {
  const [order, setOrder] = useState(items);
  const practice = usePractice();
  const save = useAction(practice?.saveOrder ?? saveCountOrder);
  const dirty = order.some((item, i) => item.productId !== items[i]?.productId);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 120, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    setOrder((list) =>
      arrayMove(
        list,
        list.findIndex((i) => i.productId === active.id),
        list.findIndex((i) => i.productId === over.id),
      ),
    );
  }

  function move(index: number, delta: number) {
    const to = index + delta;
    if (to >= 0 && to < order.length)
      setOrder((list) => arrayMove(list, index, to));
  }

  async function run(ids: string[]) {
    if (await save.run(sectionId, ids)) onClose();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Counting order</DialogTitle>
        <DialogDescription>
          Arrange products in the order you walk past them. Drag the handle, or
          use the arrows. Saved for every device in this section.
        </DialogDescription>
      </DialogHeader>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis]}
        onDragEnd={onDragEnd}
      >
        <SortableContext
          items={order.map((i) => i.productId)}
          strategy={verticalListSortingStrategy}
        >
          <ol className="-mx-1 min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-1 py-0.5">
            {order.map((item, index) => (
              <OrderRow
                key={item.productId}
                item={item}
                index={index}
                last={index === order.length - 1}
                move={move}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>

      <DialogFooter className="flex-row gap-2 sm:justify-between">
        {isCustom ? (
          <Button
            variant="ghost"
            disabled={save.pending}
            onClick={() => run([])}
          >
            <RotateCcw /> Admin order
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button variant="outline" disabled={save.pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!dirty || save.pending}
            onClick={() => run(order.map((i) => i.productId))}
          >
            {save.pending ? <Loader2 className="animate-spin" /> : <Save />}{" "}
            Save
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}

function OrderRow({
  item,
  index,
  last,
  move,
}: {
  item: Item;
  index: number;
  last: boolean;
  move: (index: number, delta: number) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.productId });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-center gap-2 rounded-xl border bg-card p-1.5 pl-1",
        isDragging && "relative z-10 border-primary shadow-lg",
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        aria-label={`Drag ${item.productName}`}
        className="flex size-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted-foreground active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-5" />
      </button>
      <span className="w-6 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {index + 1}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {item.productName}
        </span>
        <span className="block text-xs text-muted-foreground">{item.unit}</span>
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Move ${item.productName} up`}
        disabled={index === 0}
        onClick={() => move(index, -1)}
      >
        <ArrowUp />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Move ${item.productName} down`}
        disabled={last}
        onClick={() => move(index, 1)}
      >
        <ArrowDown />
      </Button>
    </li>
  );
}
