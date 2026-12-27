/**
 * Admin → Settings → QR ordering and Admin → Payments, kept in app_settings under `qr_ordering`.
 * Pure (shared by the server and the forms).
 *
 * - `enabled`: the QR pages are in the menu for roles that open them. Off by default.
 * - `guestsCanOrder`: the screen QR codes take orders (only while `enabled`). Off by default.
 * - `paused`: staff stopped new orders for now; `pauseNote` is what guests read.
 * - `useShows`: orders belong to a show and open around it (`windows`). Off by default: anyone who
 *   scans can order at any time and no shows are kept.
 * - `deliveries`: which delivery choices guests get (at the interval only with `useShows`).
 * - `workflow`: how several sections handle one order (./routing.ts).
 * - `counterPayments`: guests may pay at the counter or on delivery. On by default.
 * - `onlinePayments`: guests may pay online with Razorpay (super admins, Admin → Payments; needs keys).
 */
import { isWorkflow, type Workflow } from "./routing";
import { cleanDeliveries, cleanWindows, deliveriesNow, type Delivery, type QrWindows } from "./seats";

export const QR_SETTING_KEY = "qr_ordering";

export type QrSetting = {
  enabled: boolean;
  guestsCanOrder: boolean;
  paused: boolean;
  pauseNote: string | null;
  useShows: boolean;
  workflow: Workflow;
  deliveries: Delivery[];
  windows: QrWindows;
  counterPayments: boolean;
  onlinePayments: boolean;
  since: string | null;
  byName: string | null;
};

export const DEFAULT_DELIVERIES: Delivery[] = ["seat", "interval", "collect"];
export const MAX_PAUSE_NOTE = 160;

export function cleanQrSetting(raw: unknown): QrSetting {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const enabled = v.enabled === true;
  const deliveries = Array.isArray(v.deliveries) ? cleanDeliveries(v.deliveries) : DEFAULT_DELIVERIES;
  const useShows = v.useShows === true;
  const paused = v.paused === true;
  const counterPayments = v.counterPayments !== false;
  const onlinePayments = v.onlinePayments === true;
  return {
    enabled,
    guestsCanOrder: enabled && v.guestsCanOrder === true && deliveriesNow(deliveries, useShows).length > 0 && (counterPayments || onlinePayments),
    paused,
    pauseNote: paused && typeof v.pauseNote === "string" ? v.pauseNote.trim().slice(0, MAX_PAUSE_NOTE) || null : null,
    useShows,
    workflow: isWorkflow(v.workflow) ? v.workflow : "parts",
    deliveries,
    windows: cleanWindows(v.windows),
    counterPayments,
    onlinePayments,
    since: typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null,
    byName: typeof v.byName === "string" ? v.byName : null,
  };
}

/** What is stored: everything but who changed it last (added when saving). */
export function storedQrSetting(s: QrSetting) {
  const rest: Partial<QrSetting> = { ...s };
  delete rest.since;
  delete rest.byName;
  return rest as Omit<QrSetting, "since" | "byName">;
}
