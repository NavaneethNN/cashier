import type { Adjustments, ClosingRow, Tone } from "@/lib/closing-sheet";
import type { DayStatus } from "@/lib/constants";
import type { PreviousSheet } from "@/lib/operation-mode";
import type { EditMode } from "@/lib/sheet-grid";
import type { ReceiptDiff, VistaPeriod } from "@/lib/vista-period";
import type { UploadSheet } from "@/lib/vista-sheet";

type Base = {
  date: string;
  period: VistaPeriod;
  periodTitle: string;
  /** The previous shift(s) whose differences show in Prev. shift difference (one per kind of product in Operation 2). */
  previous: PreviousSheet[];
  rows: ClosingRow[];
  downloadHref: string;
  /** The physical opening screen for the date. */
  openingHref: string;
};

export type SheetViewData =
  | (Base & {
      kind: "location";
      sheet: UploadSheet;
      title: string;
      /** The admin's saved changes, from which the rows are worked out again on every edit. */
      adjustments: Adjustments;
      /** The sheet's checkbox: the previous shift's difference is taken off each variance. */
      carry: boolean;
      /** The previous shift's same sheet is locked (else its differences may still change). */
      previousLocked: boolean;
      /** The previous shifts whose same sheet is still open (empty when all are locked). */
      previousOpen: PreviousSheet[];
      ready: boolean;
      waitingFor: string[];
      notClosed: string[];
      staffNames: string[];
      sections: { name: string; slug: string; status: DayStatus; entryId: string | null }[];
      /** The sheet's own Vista report (the Kitchen's is optional). */
      upload: { fileName: string; at: string; by: string | null } | null;
      /** The Vista columns are filled (Kitchen: from its own report and/or the Lobby report). */
      vistaIn: boolean;
      /** The report still needed before locking ("Gold", "Lobby"), or null. */
      missingReport: string | null;
      /** Where the figures come from, when the Lobby report is shared with the Kitchen. */
      vistaNote: string | null;
      lock: { at: string; by: string | null } | null;
      receiptDiffs: ReceiptDiff[];
      receiptsEntered: number;
      /** The physical opening: sections and shifts still missing it, and how many were entered or carried forward (null when locked). */
      opening: { missing: string[]; entered: number; carried: number } | null;
    })
  | (Base & {
      kind: "overall";
      locked: boolean;
      /** The sheets whose checkbox is on (their differences are taken off the overall variance). */
      carry: string[];
      withVista: boolean;
      ready: boolean;
      locations: { key: string; title: string; vistaIn: boolean; vista: string; ready: boolean; locked: boolean; href: string }[];
    });

export type LocationData = Extract<SheetViewData, { kind: "location" }>;

export type Filter = "all" | Tone | "adjusted";

/** The selected cell: its product and its column (0 = Sl., 1 = Item description, then COLUMNS). */
export type ActiveCell = { name: string; col: number };

/** The cell being edited (its product and column), how it was opened, and the character typed to open it. */
export type Editing = { name: string; col: number; mode: EditMode; seed: string | null };

export type Edit = { key: string; value: number | string | null; reset: boolean };

export const sheetTitle = (data: SheetViewData) => `${data.kind === "location" ? data.title : "Overall"} · ${data.periodTitle}`;
