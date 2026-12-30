"use client";

import { useEffect, useMemo, useOptimistic, useState } from "react";
import { BarChart3, Minimize2 } from "lucide-react";
import { setClosingCarry, setOverallCarry } from "@/actions/closing";
import { usePermit } from "@/components/permit";
import { useAction } from "@/hooks/use-action";
import { addFlash, type Flash, FLASH_MS, liveChanges } from "@/lib/closing-live";
import { hiddenColumns, type OptionalColumn } from "@/lib/closing-columns";
import { type Adjustments, changedByAdmin, computeRow, summarize, toneOf, withShortage } from "@/lib/closing-sheet";
import { Button } from "@kg/ui/button";
import { VarianceChart } from "../stock-charts";
import { colOf, columnLayout } from "./sheet/columns";
import { ApplyEdit, CarryToggle, LiveFlash, SheetLayout } from "./sheet/contexts";
import { FullScreen } from "./sheet/full-screen";
import { LocationHeader, OverallHeader } from "./sheet/headers";
import { SheetTable } from "./sheet/sheet-table";
import { SummaryTiles } from "./sheet/summary-tiles";
import { type ActiveCell, type Edit, type Filter, sheetTitle, type SheetViewData } from "./sheet/types";

export type { SheetViewData } from "./sheet/types";

/**
 * The Stock Closing table of one sheet: every product with its Vista figures, the
 * physical closing (editable until locked) and the variance, coloured red / white /
 * green. Above it: staff counts, the Vista upload, the summary and the actions. The
 * table works like a spreadsheet and can fill the window (Full screen; Esc leaves it).
 */
export function ClosingSheetView({ data: served, shownColumns }: { data: SheetViewData; shownColumns: OptionalColumn[] }) {
  // Each edit is applied here at once, and every figure that follows from it (Received,
  // Total, Vista closing, Variance, the colours, the tiles and the chart) is worked out
  // again with the same formulas the server uses, while the change saves.
  const [adjustments, applyEdit] = useOptimistic(served.kind === "location" ? served.adjustments : NO_ADJUSTMENTS, (current: Adjustments, edit: Edit) => {
    const next = { ...current };
    if (edit.reset) delete next[edit.key];
    else next[edit.key] = edit.value;
    return next;
  });
  // The checkbox moves the variances at once too, while it saves.
  const [carry, setCarry] = useOptimistic(served.kind === "location" ? served.carry : false);
  // The Overall checkbox ticks every open location sheet's box; it shows the new state while it saves.
  const [overallCarry, setOverallCarryShown] = useOptimistic<boolean | null>(null);
  const carryAction = useAction((on: boolean) => {
    if (served.kind === "overall") {
      setOverallCarryShown(on);
      return setOverallCarry({ date: served.date, period: served.period, carry: on });
    }
    setCarry(on);
    return setClosingCarry({ date: served.date, period: served.period, sheet: served.sheet, carry: on });
  });
  const data = useMemo<SheetViewData>(
    () =>
      served.kind === "location" && !served.lock && (adjustments !== served.adjustments || carry !== served.carry)
        ? {
            ...served,
            carry,
            rows: served.rows.map((r) => withShortage(r.source ? computeRow(r.source, adjustments) : r, r.prevShortage, carry)),
          }
        : served,
    [served, adjustments, carry],
  );
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [fullScreen, setFullScreen] = useState(false);
  // The columns the sheet shows: the optional ones turned on in Settings, and any with something in
  // it on this sheet (as saved, so a column does not vanish while its last figure is being cleared).
  const hiddenKey = [...hiddenColumns(shownColumns, served.rows)].join(",");
  const layout = useMemo(() => columnLayout(new Set(hiddenKey ? hiddenKey.split(",") : [])), [hiddenKey]);
  // The selected cell is kept by its column's key, so it stays on the same column when a column shows or hides.
  const [selected, setSelected] = useState<{ name: string; key: string } | null>(null);
  const active: ActiveCell | null = selected && { name: selected.name, col: colOf(layout, selected.key) };
  const setActive = (cell: ActiveCell) => {
    const key = layout.keyAt(cell.col);
    if (key) setSelected({ name: cell.name, key });
  };
  // When the page updates by itself (ClosingLive), the figures that came from outside the sheet (a staff
  // count or entry, the physical opening) are highlighted for a moment, so the change is seen.
  const [seen, setSeen] = useState(served);
  const [flash, setFlash] = useState<Flash | null>(null);
  if (seen !== served) {
    setSeen(served);
    const changes = liveChanges(seen.rows, served.rows);
    if (changes.size > 0) setFlash((f) => addFlash(f, changes));
  }
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), FLASH_MS + 500);
    return () => clearTimeout(timer);
  }, [flash]);
  const summary = useMemo(() => summarize(data.rows), [data.rows]);
  const { canEdit } = usePermit();
  const editable = canEdit && data.kind === "location" && !data.lock;
  const locked = data.kind === "location" ? data.lock !== null : data.locked;

  const visible = data.rows.filter((r) => {
    if (search && !r.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (filter === "all") return true;
    if (filter === "adjusted") return changedByAdmin(r);
    return toneOf(r) === filter;
  });
  const variance = data.rows.filter((r) => r.variance !== null).map((r) => ({ name: r.name, variance: r.variance! }));
  const maxAbs = Math.max(0, ...variance.map((v) => Math.abs(v.variance)));

  const table = (
    <SheetTable
      data={data}
      rows={visible}
      search={search}
      onSearch={setSearch}
      filter={filter}
      onFilter={setFilter}
      fullScreen={fullScreen}
      onFullScreen={setFullScreen}
      active={active}
      onActive={setActive}
      editable={editable}
      locked={locked}
      maxAbs={maxAbs}
    />
  );

  return (
    <SheetLayout.Provider value={layout}>
      <ApplyEdit.Provider value={applyEdit}>
        <CarryToggle.Provider value={{ pending: carryAction.pending, shown: overallCarry, set: (on) => void carryAction.run(on) }}>
          <LiveFlash.Provider value={flash}>
            <section className="space-y-4" data-testid="closing-sheet">
              {data.kind === "location" ? <LocationHeader data={data} /> : <OverallHeader data={data} />}

              <SummaryTiles summary={summary} filter={filter} onFilter={setFilter} />

              {fullScreen ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed bg-card p-3 text-sm text-muted-foreground">
                    The sheet is open in full screen.
                    <Button variant="outline" onClick={() => setFullScreen(false)}>
                      <Minimize2 /> Exit full screen
                    </Button>
                  </div>
                  <FullScreen label={`${sheetTitle(data)} closing sheet`} onOpenChange={setFullScreen}>
                    {table}
                  </FullScreen>
                </>
              ) : (
                table
              )}

              {variance.length > 0 && (
                <details className="rounded-2xl border bg-card p-3 sm:p-4">
                  <summary className="cursor-pointer text-sm font-medium">
                    <BarChart3 className="mr-1.5 inline size-4 text-primary" />
                    Variance chart
                  </summary>
                  <div className="mt-3">
                    <VarianceChart items={variance} />
                  </div>
                </details>
              )}
            </section>
          </LiveFlash.Provider>
        </CarryToggle.Provider>
      </ApplyEdit.Provider>
    </SheetLayout.Provider>
  );
}

const NO_ADJUSTMENTS: Adjustments = {};
