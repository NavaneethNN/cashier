"use client";

import { useState } from "react";
import { cn } from "cn";
import type { SeatRow } from "@kg/qr/seats";

/** Row, then seat, from the screen's layout. Seats that aren't in use are left out. */
export function SeatPicker({ rows, blocked, value, onChange }: { rows: SeatRow[]; blocked: string[]; value: string; onChange: (seat: string) => void }) {
  const [row, setRow] = useState(value[0] ?? "");
  const seats = rows.find((r) => r.row === row)?.seats ?? 0;
  const free = Array.from({ length: seats }, (_, i) => `${row}${i + 1}`).filter((s) => !blocked.includes(s));
  const chip = (on: boolean) =>
    cn(
      "h-11 rounded-lg border text-base font-medium tabular-nums",
      on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground/90 hover:bg-muted",
    );
  return (
    <div className="grid gap-3" data-testid="guest-seat-picker">
      <div className="grid gap-1.5">
        <p className="text-sm font-medium">Row</p>
        <div role="radiogroup" aria-label="Row" className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5">
          {rows.map((r) => (
            <button
              key={r.row}
              type="button"
              role="radio"
              aria-checked={row === r.row}
              className={chip(row === r.row)}
              onClick={() => {
                setRow(r.row);
                if (value[0] !== r.row) onChange("");
              }}
              data-testid={`guest-row-${r.row}`}
            >
              {r.row}
            </button>
          ))}
        </div>
      </div>
      {row && (
        <div className="grid gap-1.5">
          <p className="text-sm font-medium">Seat{value ? `: ${value}` : ` in row ${row}`}</p>
          <div
            role="radiogroup"
            aria-label={`Seat in row ${row}`}
            className="grid max-h-52 grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5 overflow-y-auto"
          >
            {free.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={value === s}
                aria-label={`Seat ${s}`}
                className={chip(value === s)}
                onClick={() => onChange(s)}
                data-testid={`guest-seat-${s}`}
              >
                {s.slice(1)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
