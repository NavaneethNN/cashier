"use client";

import { type ReactNode, useContext } from "react";
import { cn } from "cn";
import { CircleAlert } from "lucide-react";
import { flashKey, type LiveField } from "@/lib/closing-live";
import { type AdjustField, type ClosingRow, physicalToneOf, toneOf } from "@/lib/closing-sheet";
import type { GridMove } from "@/lib/sheet-grid";
import { vistaKey } from "@/lib/vista-products";
import { FieldValue, PhysicalVarianceCell, VarianceBreakdown, VarianceCell } from "./cells";
import { ACTIVE_CELL, BAR_TONE, carrying, CELL_TONE, FIELD_FLASH, FIRST_COL, LIVE_FIELDS, ROW_TONE } from "./columns";
import { LiveFlash, SheetLayout } from "./contexts";
import { EditableCell } from "./editable-cell";
import { milli, q } from "./format";
import type { Editing, SheetViewData } from "./types";

/**
 * The highlight over a changed cell: it fades out on its own (a new key restarts it). Behind the
 * cell's text (the cell is its stacking context) and never in the way of a click or a tap.
 */
function FlashMark() {
  return (
    <span
      aria-hidden
      data-testid="closing-live-flash"
      className="pointer-events-none absolute inset-0 -z-10 animate-[live-flash_3s_ease-out_forwards] motion-reduce:animate-none motion-reduce:bg-amber-200/60"
    />
  );
}

export function Row({
  row,
  r,
  data,
  canEdit,
  maxAbs,
  activeCol,
  editing,
  onEdit,
  onStop,
}: {
  row: ClosingRow;
  r: number;
  data: SheetViewData;
  canEdit: boolean;
  maxAbs: number;
  activeCol: number | null;
  editing: Editing | null;
  onEdit: (row: ClosingRow, col: number, seed: string | null) => void;
  onStop: (move: GridMove | null, refocus: boolean) => void;
}) {
  const tone = toneOf(row);
  const flash = useContext(LiveFlash);
  const layout = useContext(SheetLayout);
  /** A column's index, for a column this sheet shows. */
  const COL = layout.col as Record<string, number>;
  const shows = layout.shows;
  /** The number of the change that just moved this figure of the row (for its highlight), or null. */
  const flashed = (f: LiveField) => flash?.cells.get(flashKey(row.name, f)) ?? null;
  // The product's name is highlighted with any of its figures (it stays in view while the table scrolls sideways).
  const rowFlashes = LIVE_FIELDS.map(flashed).filter((n): n is number => n !== null);
  const rowFlash = rowFlashes.length > 0 ? Math.max(...rowFlashes) : null;
  const base = "cursor-cell border-r border-b px-2 py-1.5 text-right sm:px-3";
  /** A cell; `flashId`: its figure just changed, so it is highlighted (not for the sticky cells: `relative` would undo `sticky`). */
  const td = (c: number, className: string | undefined, children?: ReactNode, flashId: number | null = null) => (
    <td data-r={r} data-c={c} className={cn(base, className, flashId !== null && "relative isolate", activeCol === c && ACTIVE_CELL)}>
      {flashId !== null && <FlashMark key={flashId} />}
      {children}
    </td>
  );
  const staffCell = "bg-sky-500/[0.06] text-sky-950";
  // The staff's Receipt and Rejection are checked against Vista's Received and Wastage (blank counts as 0),
  // where the sheet shows them (a hidden column has nothing in it to check).
  const hasUpload = data.kind === "overall" ? data.withVista : data.vistaIn;
  const receiptOff = hasUpload && shows("staffReceipt") && (row.inReport || row.staffReceipt !== null) && milli(row.staffReceipt) !== milli(row.received);
  const rejectionOff =
    hasUpload && shows("staffRejection") && (row.inReport || row.staffRejection !== null) && milli(row.staffRejection) !== milli(row.wastage);
  const off = "font-semibold text-amber-700 underline decoration-amber-400 decoration-dotted underline-offset-2";
  /** A cell the admin can change: edited in place on an open location sheet, else shown as it is. */
  const field = (c: number, f: AdjustField, className: string | undefined, valueClassName?: string, title?: string, extra?: ReactNode) =>
    td(
      c,
      cn(className, canEdit && data.kind === "location" && "p-0 sm:p-0"),
      <>
        {canEdit && data.kind === "location" ? (
          <EditableCell
            row={row}
            data={data}
            field={f}
            editing={editing?.col === c ? editing : null}
            onFocusEdit={() => onEdit(row, c, null)}
            onStop={onStop}
            valueClassName={valueClassName}
            title={title}
          />
        ) : (
          <FieldValue row={row} field={f} valueClassName={valueClassName} title={title} />
        )}
        {extra && <span className={cn("block", canEdit && data.kind === "location" && "px-2 pb-1.5 sm:px-3")}>{extra}</span>}
      </>,
      FIELD_FLASH[f] ? flashed(FIELD_FLASH[f]) : null,
    );
  return (
    <tr className={ROW_TONE[tone]} data-tone={tone} data-testid={`closing-row-${vistaKey(row.name)}`}>
      <td
        data-r={r}
        data-c={0}
        className={cn(
          base,
          ROW_TONE[tone],
          "sticky left-0 z-10 hidden text-center text-xs text-muted-foreground sm:table-cell",
          activeCol !== null && "bg-emerald-100 font-semibold text-emerald-900",
        )}
      >
        {row.slNo}
      </td>
      {td(
        FIRST_COL,
        cn(ROW_TONE[tone], "sticky left-0 z-10 max-w-32 text-left sm:left-10 sm:max-w-60"),
        // Sticky with a z-index: already the highlight's box and stacking context.
        <>
          {rowFlash !== null && <FlashMark key={rowFlash} />}
          <span className="flex items-center gap-1.5">
            <span className={cn("h-5 w-1 shrink-0 rounded-full", BAR_TONE[tone])} aria-hidden />
            <span className="block truncate text-xs font-medium sm:text-sm" title={row.name}>
              {row.name}
            </span>
          </span>
        </>,
      )}
      {field(COL.opening, "opening", undefined)}
      {field(COL.transfers, "transfers", undefined, undefined, `Received ${q(row.received ?? 0)}`)}
      {shows("adjustments") && field(COL.adjustments, "adjustments", undefined)}
      {shows("staffReceipt") &&
        field(COL.staffReceipt, "receipt", staffCell, cn(receiptOff && off), receiptOff ? `Vista received ${q(row.received ?? 0)}` : undefined)}
      {shows("complimentary") && field(COL.complimentary, "complimentary", undefined)}
      {field(COL.wastage, "wastage", undefined)}
      {shows("staffRejection") &&
        field(COL.staffRejection, "rejection", staffCell, cn(rejectionOff && off), rejectionOff ? `Vista wastage ${q(row.wastage ?? 0)}` : undefined)}
      {td(COL.total, "bg-muted/40 font-medium", <span title="Opening + Received">{q(row.total)}</span>)}
      {field(COL.sales, "sales", undefined)}
      {field(COL.vistaClosing, "vistaClosing", undefined, "font-medium")}
      {field(layout.physicalCol, "physical", CELL_TONE[tone], "font-semibold")}
      {td(
        COL.prevShortage,
        cn("bg-muted/40", !carrying(data) && "text-muted-foreground"),
        row.prevShortage === null ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <span
            title={carrying(data) ? "Taken off the variance" : "Not taken off the variance"}
            className={cn(carrying(data) && cn("font-medium", row.prevShortage < 0 ? "text-red-700" : "text-emerald-700"))}
          >
            {q(row.prevShortage)}
          </span>
        ),
      )}
      {td(
        COL.variance,
        CELL_TONE[tone],
        data.kind === "overall" && row.variance !== null && row.parts && row.parts.length > 0 ? (
          <VarianceBreakdown row={row} parts={row.parts} tone={tone} maxAbs={maxAbs} />
        ) : (
          <VarianceCell row={row} tone={tone} maxAbs={maxAbs} />
        ),
      )}
      {td(
        COL.physicalOpening,
        "bg-muted/40",
        row.physicalOpening === null ? (
          <span className="text-muted-foreground" title="No physical opening entered">
            —
          </span>
        ) : (
          <span className="font-medium">{q(row.physicalOpening)}</span>
        ),
        flashed("opening"),
      )}
      {td(COL.physicalVariance, CELL_TONE[physicalToneOf(row)], <PhysicalVarianceCell row={row} />)}
      {shows("returnToStore") && field(COL.returnToStore, "returnToStore", undefined)}
      {field(
        COL.remarks,
        "note",
        "max-w-72 text-left text-xs whitespace-normal",
        "text-foreground",
        undefined,
        (row.notCounted || row.remark || row.flags.length > 0 || receiptOff || rejectionOff) && (
          <>
            {row.notCounted && <span className="block font-medium text-warning">Not counted</span>}
            {row.remark && <span className="block text-muted-foreground">{row.remark}</span>}
            {row.flags.map((f) => (
              <span key={f} className="flex items-start gap-1 text-warning">
                <CircleAlert className="mt-0.5 size-3 shrink-0" /> {f}
              </span>
            ))}
            {(receiptOff || rejectionOff) && (
              <span className="block text-amber-700">
                {receiptOff && rejectionOff ? "Receipt and Rejection differ" : receiptOff ? "Receipt differs" : "Rejection differs"} from Vista
              </span>
            )}
          </>
        ),
      )}
    </tr>
  );
}
