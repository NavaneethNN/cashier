"use client";

import { useEffect } from "react";
import { LiveStatus } from "@/components/live-status";
import { useLiveVersion } from "@kg/ui/hooks/use-live-version";
import type { VistaPeriod } from "@/lib/vista-period";

/**
 * Keeps the Stock Closing page up to date while it is on screen: staff submitting or editing a
 * count, their Receipt & Rejection, a Vista upload, a physical opening, another person's changes
 * on a sheet, a lock or unlock (here or on a previous shift's sheet) show within a few seconds,
 * without reloading. Typing in a cell or an open confirmation is never interrupted: the page
 * updates as soon as it is done.
 */
export function ClosingLive({ date, period, version }: { date: string; period: VistaPeriod; version: string }) {
  const live = useLiveVersion({ url: `/api/admin/closing/live?date=${date}&period=${period}`, version, hold: busyOnSheet });

  // The page shows this date: keep it in the address, so a refresh after the business day changes
  // (or after an action) stays on it instead of moving to the new day. Not Next's own history state
  // (null), so the router takes the new address.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("date") === date) return;
    url.searchParams.set("date", date);
    window.history.replaceState(null, "", url);
  }, [date]);

  return <LiveStatus live={live} />;
}

/** Someone is typing in a cell, or a confirmation (Lock, Unlock) is open: a refresh waits. */
function busyOnSheet(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.closest("[data-cell-editor]")) return true;
  // The full screen view is a dialog too, but the sheet in it should keep updating.
  return document.querySelector('[role="alertdialog"], [role="dialog"]:not([data-sheet-full-screen])') !== null;
}
