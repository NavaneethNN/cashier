"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import {
  BROWSER_PRINTER,
  DEFAULT_PRINTER_SETTINGS,
  MAX_USB_PRINTERS,
  parsePrinterSettings,
  parseUsbPrinterKey,
  PRINTER_SETTINGS_KEY,
  type PrinterSettings,
  usbPrinterKey,
  withoutPrinter,
} from "@/lib/qr/printer-settings";
import { encodeEscPos, type PaperWidth, type Ticket, type TicketLine, ticketLines } from "@/lib/qr/ticket";
import {
  choosePrinter,
  describeUsbDevice,
  findPrinters,
  isUsbPrintingSupported,
  printBytes,
  type UsbDevice,
  usbPrinterId,
  UsbPrinterError,
  watchUsbDevices,
} from "@/lib/qr/usb-printer";

/** ready: can print now · searching: looking for the saved USB printer · unplugged · unsupported: no USB in this browser */
export type PrinterState = "ready" | "searching" | "unplugged" | "unsupported";
export type PrinterInfo = { id: string; kind: "browser" | "usb"; name: string; paper: PaperWidth; state: PrinterState };
/** Lays out something to print (an order's ticket, an Interval Mode KOT) for a paper width; `ascii` for receipt printers. */
export type Printable = (paper: PaperWidth, options: { ascii: boolean }) => TicketLine[];
/** What waits in the print-only area for the browser's print window. */
export type BrowserJob = { render: Printable; paper: PaperWidth; page: "roll" | "a4" };

function readSettings(): PrinterSettings {
  try {
    return parsePrinterSettings(JSON.parse(localStorage.getItem(PRINTER_SETTINGS_KEY) ?? "null"));
  } catch {
    return DEFAULT_PRINTER_SETTINGS;
  }
}

/** Puts the ticket in the print-only area, opens the print window and waits for it to close, so tickets don't replace each other. */
function printWithBrowser(show: () => void) {
  flushSync(show);
  return new Promise<void>((resolve) => {
    const done = () => {
      window.removeEventListener("afterprint", done);
      clearTimeout(fallback);
      resolve();
    };
    const fallback = setTimeout(done, 60_000);
    window.addEventListener("afterprint", done);
    window.print();
  });
}

/**
 * This computer's ticket printers (see lib/qr/printer-settings.ts): USB printers are found again on
 * every visit and when plugged back in. Follows the Srimurugan app (src/components/useKotPrinter.ts).
 */
export function useTicketPrinter() {
  const [settings, setSettings] = useState(DEFAULT_PRINTER_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [usbSupported, setUsbSupported] = useState(false);
  const [devices, setDevices] = useState<Record<string, UsbDevice>>({});
  /** The saved printers the last search was for; until it matches, the search is still running. */
  const [searchedFor, setSearchedFor] = useState<string | null>(null);
  const [job, setJob] = useState<BrowserJob | null>(null);

  // Storage and USB exist only in the browser, so they are read after the page is there.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettings(readSettings());
      setUsbSupported(isUsbPrintingSupported());
      setLoaded(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(PRINTER_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* storage off: the settings last for this visit */
    }
  }, [loaded, settings]);

  const saved = settings.usb.map((p) => p.id).join("\n");
  useEffect(() => {
    if (!usbSupported || !saved) return;
    const ids = saved.split("\n");
    let stopped = false;
    const search = async () => {
      const found = await findPrinters(ids.map(parseUsbPrinterKey)).catch(() => ids.map(() => null));
      if (stopped) return;
      setDevices(Object.fromEntries(ids.flatMap((id, i) => (found[i] ? [[id, found[i]!]] : []))));
      setSearchedFor(saved);
    };
    void search();
    const unwatch = watchUsbDevices(() => void search());
    return () => {
      stopped = true;
      unwatch();
    };
  }, [usbSupported, saved]);

  const printers = useMemo<PrinterInfo[]>(
    () => [
      { id: BROWSER_PRINTER, kind: "browser", name: "Print window", paper: settings.browser.paper, state: "ready" },
      ...settings.usb.map((p): PrinterInfo => ({
        ...p,
        kind: "usb",
        state: !usbSupported ? "unsupported" : devices[p.id] ? "ready" : searchedFor !== saved ? "searching" : "unplugged",
      })),
    ],
    [settings.browser.paper, settings.usb, usbSupported, devices, searchedFor, saved],
  );

  const update = useCallback((patch: Partial<PrinterSettings>) => setSettings((s) => ({ ...s, ...patch })), []);

  /** Asks for a USB printer (call from a click) and adds it to this computer. */
  const connectUsb = useCallback(
    async (showAll = false): Promise<string> => {
      const device = await choosePrinter(showAll);
      const identity = usbPrinterId(device);
      const id = usbPrinterKey(identity);
      const existing = settings.usb.find((p) => p.id === id);
      if (!existing && settings.usb.length >= MAX_USB_PRINTERS)
        throw new UsbPrinterError(`This computer already has ${MAX_USB_PRINTERS} USB printers. Remove one first.`);
      setDevices((d) => ({ ...d, [id]: device }));
      if (existing) {
        // Two printers of one model without serial numbers look the same to the browser.
        return `${existing.name} is already set up.${identity.serialNumber ? "" : " The browser can't tell two printers of this model apart, so use the second one on another computer."}`;
      }
      const name = describeUsbDevice(device);
      setSettings((s) => ({
        ...s,
        usb: [...s.usb, { id, name, paper: "80mm" }],
        // The first receipt printer takes over from the print window.
        main: s.usb.length === 0 && s.main === BROWSER_PRINTER ? id : s.main,
      }));
      return `Added ${name}.`;
    },
    [settings.usb],
  );

  const removeUsb = useCallback(
    async (id: string) => {
      setSettings((s) => withoutPrinter(s, id));
      const device = devices[id];
      setDevices((d) => Object.fromEntries(Object.entries(d).filter(([key]) => key !== id)));
      await device?.forget?.().catch(() => undefined);
    },
    [devices],
  );

  const printLines = useCallback(
    async (render: Printable, printerId: string) => {
      if (printerId === BROWSER_PRINTER) return printWithBrowser(() => setJob({ render, ...settings.browser }));
      const config = settings.usb.find((p) => p.id === printerId);
      if (!config) throw new UsbPrinterError("That printer isn't set up on this computer any more. Choose another in Printers.");
      const device = devices[printerId];
      if (!device) throw new UsbPrinterError(`${config.name} isn't connected. Check that it is on and its USB cable is in.`);
      await printBytes(device, encodeEscPos(render(config.paper, { ascii: true })));
    },
    [settings.browser, settings.usb, devices],
  );
  const print = useCallback(
    (ticket: Ticket, printerId: string) => printLines((paper, options) => ticketLines(ticket, paper, options), printerId),
    [printLines],
  );

  const inUse = new Set([settings.main, ...Object.values(settings.sections)]);
  return {
    settings,
    loaded,
    usbSupported,
    printers,
    update,
    connectUsb,
    removeUsb,
    print,
    printLines,
    job,
    /** Printers this computer prints on that aren't connected. */
    offline: printers.filter((p) => p.kind === "usb" && inUse.has(p.id) && (p.state === "unplugged" || p.state === "unsupported")),
  };
}

export type TicketPrinter = ReturnType<typeof useTicketPrinter>;
