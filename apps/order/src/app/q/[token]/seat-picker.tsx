"use client";

import { useState } from "react";
import { cn } from "cn";
import { splitSeat, type SeatRow } from "@kg/qr/seats";

/** Tiles to a line: whichever of 6, 5 or 4 leaves the fullest last line, so the grid looks even. Long rows of seats always get 6. */
function tilesPerLine(n: number): number {
  if (n < 4) return 4;
  const fill = (c: number) => (n % c || c) / c;
  return (n > 24 ? [6] : n > 16 ? [6, 5] : [6, 5, 4]).reduce((best, c) => (fill(c) > fill(best) ? c : best));
}

/**
 * The seat as printed on the ticket, in two taps: the row, then the seat in it. One question at a time,
 * and both answers stay in view above; tapping one changes it. Seats that aren't in use are left out.
 */
export function SeatPicker({ rows, blocked, value, onPick }: { rows: SeatRow[]; blocked: string[]; value: string; onPick: (seat: string) => void }) {
  const only = rows.length === 1 ? rows[0]!.row : "";
  const valueRow = splitSeat(value)?.row;
  const [row, setRow] = useState(valueRow ?? only);
  const [asking, setAsking] = useState<"row" | "seat">(row ? "seat" : "row");
  const seats = rows.find((r) => r.row === row)?.seats ?? 0;
  const free = Array.from({ length: seats }, (_, i) => `${row}${i + 1}`).filter((s) => !blocked.includes(s));
  const picked = valueRow === row ? value : "";
  const tiles =
    asking === "row"
      ? rows.map((r) => ({
          key: r.row,
          text: r.row,
          on: r.row === row,
          testId: `guest-row-${r.row}`,
          label: `Row ${r.row}`,
          pick: () => {
            setRow(r.row);
            setAsking("seat");
          },
        }))
      : free.map((s) => ({ key: s, text: s.slice(row.length), on: s === picked, testId: `guest-seat-${s}`, label: `Seat ${s}`, pick: () => onPick(s) }));
  const answers = [
    { key: "row", label: "Row", value: row, off: rows.length === 1 },
    { key: "seat", label: "Seat", value: picked.slice(row.length), off: !row },
  ] as const;
  return (
    <div className="guest-columns grid gap-5" data-testid="guest-seat-picker">
      <div className="grid grid-cols-2 gap-2">
        {answers.map((a) => (
          <button
            key={a.key}
            type="button"
            aria-pressed={asking === a.key}
            disabled={a.off}
            onClick={() => setAsking(a.key)}
            className={cn(
              "flex h-16 items-center justify-between rounded-2xl px-4 ring-1 transition-[background-color,box-shadow] duration-300 ring-inset",
              asking === a.key ? "bg-primary/20 ring-2 ring-(--ring)" : "bg-white/5 ring-white/8",
            )}
            data-testid={`guest-answer-${a.key}`}
          >
            <span className="text-[15px] text-muted-foreground">{a.label}</span>
            <span key={a.value} className={cn("font-headline text-[1.75rem] tabular-nums", a.value ? "pop" : "text-muted-foreground/60")}>
              {a.value || "–"}
            </span>
          </button>
        ))}
      </div>
      <div
        key={asking}
        role="radiogroup"
        aria-label={asking === "row" ? "Row" : `Seat in row ${row}`}
        className="step grid content-start gap-2"
        style={{ gridTemplateColumns: `repeat(${tilesPerLine(tiles.length)}, minmax(0, 1fr))` }}
      >
        {tiles.map((t) => (
          <button
            key={t.key}
            type="button"
            role="radio"
            aria-checked={t.on}
            aria-label={t.label}
            onClick={t.pick}
            className={cn(
              "press font-display h-11 rounded-xl text-[17px] font-semibold tabular-nums",
              t.on ? "bg-primary text-primary-foreground" : "bg-white/7 text-foreground/90 [@media(hover:hover)]:hover:bg-white/12",
            )}
            data-testid={t.testId}
          >
            {t.text}
          </button>
        ))}
      </div>
    </div>
  );
}
