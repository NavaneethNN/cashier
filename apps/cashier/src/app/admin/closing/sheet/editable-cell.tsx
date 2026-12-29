"use client";

import { useContext, useEffect, useRef, useState, useTransition } from "react";
import { cn } from "cn";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { adjustClosing } from "@/actions/closing";
import { type AdjustField, adjustmentKey, type ClosingRow, NOTE_MAX, readFigure, rowField } from "@/lib/closing-sheet";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { editKeyMove, type GridMove } from "@/lib/sheet-grid";
import { useLiveHold } from "@kg/ui/hooks/use-live-hold";
import { FieldValue } from "./cells";
import { FIELD_LABEL, ORIGIN, RESET_LABEL } from "./columns";
import { ApplyEdit } from "./contexts";
import { draftBase, draftKey, fieldText } from "./drafts";
import { show } from "./format";
import type { Edit, Editing, LocationData } from "./types";

/** Typed text that means the value already shown (12.50 for 12.5, 10+2 for 12) changes nothing. */
function sameFigure(field: AdjustField, typed: string, shown: string): boolean {
  if (typed.trim() === shown) return true;
  const a = readFigure(field, typed);
  const b = readFigure(field, shown);
  return a.ok && b.ok && a.value === b.value;
}

/** The admin's change, as it is kept: null resets the figure to the staff's or Vista's. */
const toEdit = (row: ClosingRow, field: AdjustField, next: string | null): Edit | null => {
  const key = adjustmentKey(field, row.name);
  if (next === null) return { key, value: null, reset: true };
  const parsed = readFigure(field, next);
  return parsed.ok ? { key, value: parsed.value, reset: false } : null;
};

/**
 * A cell the admin can change, edited in place like a spreadsheet cell: a figure (sums
 * such as 1+1 or =10+2 are worked out) or, in Remarks, a note. Typed values stay on the
 * device until saved; the table shows the change and everything that follows from it at
 * once, while it saves.
 */
export function EditableCell({
  row,
  data,
  field,
  editing,
  onFocusEdit,
  onStop,
  valueClassName,
  title,
}: {
  row: ClosingRow;
  data: LocationData;
  field: AdjustField;
  editing: Editing | null;
  onFocusEdit: () => void;
  onStop: (move: GridMove | null, refocus: boolean) => void;
  valueClassName?: string;
  title?: string;
}) {
  const key = draftKey(data, row, field);
  const current = fieldText(row, field);
  const base = draftBase(row, field);
  const shown = rowField(row, field);
  const apply = useContext(ApplyEdit);
  const isNote = field === "note";
  const hasDraft = useHasDraft(key, base);
  const [text, setText] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useLiveHold(pending);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  /** This edit was saved or cancelled, so the blur that follows must not save it again. */
  const done = useRef(false);
  const open = editing !== null || hasDraft || pending;
  const value = text ?? editing?.seed ?? loadDraft<string>(key, base) ?? current;

  useEffect(() => {
    if (!editing) return;
    done.current = false;
    const el = input.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    // Typing over the cell puts the caret after what was typed; F2 or a second click selects the value.
    if (editing.mode === "enter") el.setSelectionRange(el.value.length, el.value.length);
    else el.select();
  }, [editing]);

  const cancel = () => {
    done.current = true;
    clearDraft(key);
    setText(null);
    setError(null);
    onStop(null, true);
  };

  const commit = (next: string | null, move: GridMove | null, refocus: boolean) => {
    if (done.current) return;
    done.current = true;
    onStop(move, refocus);
    if (next !== null && sameFigure(field, next, current)) {
      clearDraft(key);
      setText(null);
      setError(null);
      return;
    }
    const edit = toEdit(row, field, next);
    if (!edit && next !== null) {
      // Caught here at once (a letter in a figure, a sum that does not work out); the typed text stays.
      const parsed = readFigure(field, next);
      const message = parsed.ok ? "Check the value" : parsed.error;
      setError(message);
      toast.error(`${row.name}, ${FIELD_LABEL[field]}: ${message}`);
      return;
    }
    start(async () => {
      if (edit) apply(edit);
      try {
        const res = await adjustClosing({ date: data.date, period: data.period, sheet: data.sheet, product: row.name, field, value: next });
        setText(null);
        if (res.ok) {
          clearDraft(key);
          setError(null);
        } else {
          // The typed value stays (as a draft) with the message, for another try.
          setError(res.error);
          toast.error(`${row.name}, ${FIELD_LABEL[field]}: ${res.error}`);
        }
      } catch {
        setText(null);
        toast.error("Could not reach the server. Check your connection and try again.");
      }
    });
  };

  if (!open) {
    return (
      <span className="block px-2 py-1.5 sm:px-3">
        <FieldValue row={row} field={field} className="border-b border-dashed border-current/25" valueClassName={valueClassName} title={title} />
      </span>
    );
  }

  return (
    <div data-cell-editor className="space-y-1 px-1.5 py-1">
      <div className="relative">
        <input
          ref={input}
          inputMode={isNote ? "text" : "decimal"}
          enterKeyHint="next"
          maxLength={isNote ? NOTE_MAX : undefined}
          autoComplete="off"
          // The input fills the cell; size 1 stops its default width (20 characters) from widening the column.
          size={1}
          value={value}
          disabled={pending}
          aria-label={`${FIELD_LABEL[field]} of ${row.name}`}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
            saveDraft(key, e.target.value, base);
          }}
          onFocus={() => {
            if (!editing) onFocusEdit();
          }}
          onBlur={() => {
            if (editing) commit(value, null, false);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.preventDefault();
              cancel();
              return;
            }
            const move = editKeyMove(e.key, e.shiftKey, editing?.mode ?? "edit");
            if (move) {
              e.preventDefault();
              commit(value, move, true);
            }
          }}
          className={cn(
            "h-8 w-full rounded-md border border-primary bg-white px-2 text-sm font-semibold text-foreground ring-3 ring-primary/20 outline-none aria-invalid:border-destructive",
            isNote ? "min-w-40 text-left font-normal" : "min-w-20 text-right",
          )}
        />
        {pending && <Loader2 className="absolute top-2 left-1.5 size-4 animate-spin text-primary" />}
      </div>
      {error && <p className="text-left text-[11px] leading-tight text-destructive">{error}</p>}
      {shown.adjusted && editing && (
        <button
          type="button"
          className="flex w-full items-center justify-end gap-1 text-[11px] font-medium text-primary"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => commit(null, null, true)}
          disabled={pending}
        >
          <RotateCcw className="size-3" /> {RESET_LABEL[field]}
          {ORIGIN[field] && ` ${shown.original === null ? "blank" : show(shown.original)}`}
        </button>
      )}
    </div>
  );
}
