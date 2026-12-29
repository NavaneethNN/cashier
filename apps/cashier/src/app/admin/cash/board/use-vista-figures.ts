"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { saveVistaFigures } from "@/actions/cash";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { parseOptionalAmount } from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";
import { vistaDraftKey } from "./drafts";
import { type Field, sameText, type SaveState, serverText, vistaEditable, type VistaText } from "./vista";

/** The Vista figures being typed, by staff member: saved shortly after typing, and kept on this device until they are. */
export function useVistaFigures({ date, rows, restore, canEdit }: { date: string; rows: AdminCashRow[]; restore: boolean; canEdit: boolean }) {
  // Vista figures as typed. Adopts the server's values for rows not being edited here.
  const [restored] = useState(() => (restore ? loadDraft<Record<string, VistaText>>(vistaDraftKey(date)) : null) ?? {});
  const [vista, setVista] = useState<Record<string, VistaText>>(() =>
    Object.fromEntries(rows.map((r) => [r.userId, vistaEditable(r, canEdit) && restored[r.userId] ? restored[r.userId] : serverText(r)])),
  );
  const [base, setBase] = useState(rows);
  if (rows !== base) {
    setVista((mine) =>
      Object.fromEntries(
        rows.map((r) => {
          const before = base.find((b) => b.userId === r.userId);
          const local = mine[r.userId];
          const untouched = !local || !before || (sameText(local.cash, serverText(before).cash) && sameText(local.card, serverText(before).card));
          return [r.userId, untouched ? serverText(r) : local];
        }),
      ),
    );
    setBase(rows);
  }
  const vistaRef = useRef(vista);
  useEffect(() => {
    vistaRef.current = vista;
  }, [vista]);

  const [initialSaveState] = useState<Record<string, SaveState>>(() =>
    Object.fromEntries(
      rows
        .filter((r) => vistaEditable(r, canEdit) && restored[r.userId])
        .filter((r) => !sameText(restored[r.userId].cash, serverText(r).cash) || !sameText(restored[r.userId].card, serverText(r).card))
        .map((r) => [r.userId, "saving" as const]),
    ),
  );
  const [saveState, setSaveState] = useState<Record<string, SaveState>>(initialSaveState);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const flush = useCallback(
    async (userId: string) => {
      const v = vistaRef.current[userId];
      if (!v) return;
      if (!parseOptionalAmount(v.cash).ok || !parseOptionalAmount(v.card).ok) {
        setSaveState((s) => ({ ...s, [userId]: "invalid" }));
        return;
      }
      setSaveState((s) => ({ ...s, [userId]: "saving" }));
      try {
        const res = await saveVistaFigures({ userId, businessDate: date, cash: v.cash, card: v.card });
        if (res.ok) setSaveState((s) => ({ ...s, [userId]: "saved" }));
        else {
          setSaveState((s) => ({ ...s, [userId]: "error" }));
          toast.error(res.error);
        }
      } catch {
        setSaveState((s) => ({ ...s, [userId]: "error" }));
        toast.error("Could not reach the server. The Vista figures are not saved.");
      }
    },
    [date],
  );

  function changeVista(userId: string, field: Field, text: string) {
    setVista((v) => ({ ...v, [userId]: { ...(v[userId] ?? { cash: "", card: "" }), [field]: text } }));
    setSaveState((s) => ({ ...s, [userId]: "saving" }));
    clearTimeout(timers.current.get(userId));
    timers.current.set(
      userId,
      setTimeout(() => void flush(userId), 700),
    );
  }
  useEffect(() => {
    const t = timers.current;
    return () => t.forEach((x) => clearTimeout(x));
  }, []);

  // Figures not saved to the server yet stay on this device (reload, Back, closed browser).
  useEffect(() => {
    if (!restore || !canEdit) return;
    const unsaved = Object.fromEntries(
      rows
        .filter((r) => vistaEditable(r, canEdit) && vista[r.userId])
        .filter((r) => !sameText(vista[r.userId].cash, serverText(r).cash) || !sameText(vista[r.userId].card, serverText(r).card))
        .map((r) => [r.userId, vista[r.userId]]),
    );
    if (Object.keys(unsaved).length) saveDraft(vistaDraftKey(date), unsaved);
    else clearDraft(vistaDraftKey(date));
  }, [restore, canEdit, rows, vista, date]);

  // Save the figures restored from a previous visit (as if just typed).
  useEffect(() => {
    for (const userId of Object.keys(initialSaveState))
      timers.current.set(
        userId,
        setTimeout(() => void flush(userId), 0),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for what was restored on load
  }, []);

  return { vista, saveState, changeVista };
}
