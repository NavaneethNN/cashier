/**
 * Admin → Settings → QR ordering and Admin → Payments, kept in app_settings under `qr_ordering`.
 * Pure (shared by the server and the forms).
 *
 * - `enabled`: the QR pages are in the menu for roles that open them. Off by default.
 * - `guestsCanOrder`: the screen QR codes take orders (only while `enabled`). Off by default.
 * - `deliveries`: which delivery choices guests get (the pilot starts with interval and collect).
 * - `windows`: when a show takes orders.
 * - `counterPayments`: guests may pay at the counter or on delivery. On by default.
 * - `onlinePayments`: guests may pay online with Razorpay (super admins, Admin → Payments; needs keys).
 */
import { cleanDeliveries, cleanWindows, type Delivery, type QrWindows } from "./seats.ts";

export const QR_SETTING_KEY = "qr_ordering";

export type QrSetting = {
  enabled: boolean;
  guestsCanOrder: boolean;
  deliveries: Delivery[];
  windows: QrWindows;
  counterPayments: boolean;
  onlinePayments: boolean;
  since: string | null;
  byName: string | null;
};

export const DEFAULT_DELIVERIES: Delivery[] = ["interval", "collect"];

export function cleanQrSetting(raw: unknown): QrSetting {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const enabled = v.enabled === true;
  const deliveries = Array.isArray(v.deliveries) ? cleanDeliveries(v.deliveries) : DEFAULT_DELIVERIES;
  const counterPayments = v.counterPayments !== false;
  const onlinePayments = v.onlinePayments === true;
  return {
    enabled,
    guestsCanOrder: enabled && v.guestsCanOrder === true && deliveries.length > 0 && (counterPayments || onlinePayments),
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
