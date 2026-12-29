/**
 * The kitchen-ticket printers of one computer. Printers are plugged into that computer, so these
 * settings live in its browser, not in the database: the browser's own print window plus up to 4
 * USB receipt printers, which one prints each section's tickets, and whether new orders print by
 * themselves. Follows the Srimurugan app (src/lib/kotPrinterSettings.ts). Pure.
 */
import type { PaperWidth } from "./ticket";

export const BROWSER_PRINTER = "browser";
/** A section whose tickets another computer prints. */
export const NOT_HERE = "off";
export const MAX_USB_PRINTERS = 4;

export type UsbPrinterConfig = {
  /** usbPrinterKey() of the device: how it is found again after a restart. */
  id: string;
  name: string;
  paper: PaperWidth;
};

export type PrinterSettings = {
  /** `page`: a receipt roll, or the ticket at the top of an A4 sheet. */
  browser: { paper: PaperWidth; page: "roll" | "a4" };
  usb: UsbPrinterConfig[];
  /** Prints sections without a choice of their own: BROWSER_PRINTER or a USB printer's id. */
  main: string;
  /** Section id (or "none") → printer id, or NOT_HERE. */
  sections: Record<string, string>;
  autoPrint: boolean;
};

export const PRINTER_SETTINGS_KEY = "kgc:qr-printers";
export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  browser: { paper: "80mm", page: "roll" },
  usb: [],
  main: BROWSER_PRINTER,
  sections: {},
  autoPrint: false,
};

/** A USB printer's identity as a stable string. Two of a model without serial numbers share one. */
export const usbPrinterKey = (p: { vendorId: number; productId: number; serialNumber?: string }) => `${p.vendorId}:${p.productId}:${p.serialNumber ?? ""}`;

export function parseUsbPrinterKey(key: string): { vendorId: number; productId: number; serialNumber?: string } {
  const [vendorId, productId, ...serial] = key.split(":");
  const serialNumber = serial.join(":");
  return { vendorId: Number(vendorId), productId: Number(productId), ...(serialNumber && { serialNumber }) };
}

const record = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const paperOf = (v: unknown): PaperWidth => (v === "58mm" ? "58mm" : "80mm");

/** Stored settings, with anything missing or malformed back to the default. */
export function parsePrinterSettings(value: unknown): PrinterSettings {
  const stored = record(value);
  const browser = record(stored.browser);
  const usb: UsbPrinterConfig[] = [];
  for (const entry of Array.isArray(stored.usb) ? stored.usb : []) {
    const p = record(entry);
    if (typeof p.id !== "string" || !/^\d{1,5}:\d{1,5}:/.test(p.id) || usb.length >= MAX_USB_PRINTERS || usb.some((x) => x.id === p.id)) continue;
    usb.push({ id: p.id, name: typeof p.name === "string" && p.name.trim() ? p.name.trim().slice(0, 80) : "USB printer", paper: paperOf(p.paper) });
  }
  const known = new Set([BROWSER_PRINTER, ...usb.map((p) => p.id)]);
  const sections: Record<string, string> = {};
  for (const [key, route] of Object.entries(record(stored.sections))) {
    if (typeof route === "string" && (route === NOT_HERE || known.has(route))) sections[key] = route;
  }
  return {
    browser: { paper: paperOf(browser.paper), page: browser.page === "a4" ? "a4" : "roll" },
    usb,
    main: typeof stored.main === "string" && known.has(stored.main) ? stored.main : BROWSER_PRINTER,
    sections,
    autoPrint: stored.autoPrint === true,
  };
}

/** The printer for a section's tickets on this computer, or null if another computer prints them. */
export function printerFor(settings: PrinterSettings, sectionKey: string): string | null {
  const route = settings.sections[sectionKey] ?? settings.main;
  return route === NOT_HERE ? null : route;
}

/**
 * Takes a USB printer off. Its sections go back to the main printer (the print window if it was
 * the main one). Printing by itself then stops, so print windows don't start popping up.
 */
export function withoutPrinter(s: PrinterSettings, id: string): PrinterSettings {
  const used = s.main === id || Object.values(s.sections).includes(id);
  return {
    ...s,
    usb: s.usb.filter((p) => p.id !== id),
    main: s.main === id ? BROWSER_PRINTER : s.main,
    sections: Object.fromEntries(Object.entries(s.sections).filter(([, route]) => route !== id)),
    autoPrint: s.autoPrint && !used,
  };
}
