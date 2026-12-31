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
 * - `handledBy`: a section whose items another section takes orders for (the Kitchen's by the Lobby,
 *   where it stands), section id → section id.
 * - `noDeliveries`: sections that take no QR orders at all (the Box Office), by id: they serve no seats
 *   and make no items, and the people in them have none on their Orders screen.
 * - `pickupStep`: the delivering section confirms it fetched the other sections' items (`parts`).
 * - `hideGuest`: a section making items for another one sees "From Ground Floor", not the guest and seat.
 * - `spendTarget`: guests get one spend target at checkout, with money off once their order reaches it
 *   (./spend-target.ts). Off by default; Admin → Upsell.
 * - `onlinePayments`: guests pay with Razorpay (super admins, Admin → Payments; needs keys). It is the
 *   only way to pay, so nobody can order while it is off.
 */
import { cleanHandledBy, cleanSectionIds, type HandledBy, isWorkflow, type Workflow } from "./routing";
import { cleanDeliveries, cleanWindows, deliveriesNow, type Delivery, type QrWindows } from "./seats";

export const QR_SETTING_KEY = "qr_ordering";

export type QrSetting = {
  enabled: boolean;
  guestsCanOrder: boolean;
  paused: boolean;
  pauseNote: string | null;
  useShows: boolean;
  workflow: Workflow;
  handledBy: HandledBy;
  noDeliveries: string[];
  pickupStep: boolean;
  hideGuest: boolean;
  deliveries: Delivery[];
  windows: QrWindows;
  onlinePayments: boolean;
  spendTarget: boolean;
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
  const onlinePayments = v.onlinePayments === true;
  const noDeliveries = cleanSectionIds(v.noDeliveries);
  return {
    enabled,
    guestsCanOrder: enabled && v.guestsCanOrder === true && deliveriesNow(deliveries, useShows).length > 0 && onlinePayments,
    paused,
    pauseNote: paused && typeof v.pauseNote === "string" ? v.pauseNote.trim().slice(0, MAX_PAUSE_NOTE) || null : null,
    useShows,
    workflow: isWorkflow(v.workflow) ? v.workflow : "parts",
    handledBy: cleanHandledBy(v.handledBy, noDeliveries),
    noDeliveries,
    pickupStep: v.pickupStep !== false,
    hideGuest: v.hideGuest !== false,
    deliveries,
    windows: cleanWindows(v.windows),
    onlinePayments,
    spendTarget: v.spendTarget === true,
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
