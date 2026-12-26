/**
 * Admin → Settings → QR ordering, kept in app_settings under `qr_ordering`. Pure (shared by the
 * server and the settings form).
 *
 * - `enabled`: the QR pages (QR menu, Screens and shows, and later Orders and the staff order
 *   screens) are in the menu for roles that open them. Off by default: nothing changes for anyone.
 * - `guestsCanOrder`: the screen QR codes take orders. Off by default, and only possible while
 *   `enabled` is on.
 * - `deliveries`: which delivery choices guests get (the pilot starts with interval and collect).
 * - `windows`: when a show takes orders.
 */
import { cleanDeliveries, cleanWindows, type Delivery, type QrWindows } from "./seats.ts";

export const QR_SETTING_KEY = "qr_ordering";

export type QrSetting = {
  enabled: boolean;
  guestsCanOrder: boolean;
  deliveries: Delivery[];
  windows: QrWindows;
  since: string | null;
  byName: string | null;
};

export const DEFAULT_DELIVERIES: Delivery[] = ["interval", "collect"];

export function cleanQrSetting(raw: unknown): QrSetting {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const enabled = v.enabled === true;
  const deliveries = Array.isArray(v.deliveries) ? cleanDeliveries(v.deliveries) : DEFAULT_DELIVERIES;
  return {
    enabled,
    guestsCanOrder: enabled && v.guestsCanOrder === true && deliveries.length > 0,
    deliveries,
    windows: cleanWindows(v.windows),
    since: typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null,
    byName: typeof v.byName === "string" ? v.byName : null,
  };
}
