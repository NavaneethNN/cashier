/**
 * Printing on a USB receipt printer straight from the browser with WebUSB (Chrome and Edge on a
 * computer or Android). Browser only. Copied from the Srimurugan app (src/lib/usbPrinter.ts). A
 * page can use only a USB device the person allowed once, from a button press; after that the
 * browser offers it to this site on every visit, which is how the printer is found again.
 */

// Minimal WebUSB types (not part of TypeScript's DOM library).
type UsbEndpoint = { direction: "in" | "out"; type: "bulk" | "interrupt" | "isochronous"; endpointNumber: number };
type UsbAlternate = { interfaceClass: number; endpoints: UsbEndpoint[] };
type UsbInterface = { interfaceNumber: number; claimed: boolean; alternate: UsbAlternate };
type UsbConfiguration = { configurationValue: number; interfaces: UsbInterface[] };
export type UsbDevice = {
  vendorId: number;
  productId: number;
  productName?: string;
  manufacturerName?: string;
  serialNumber?: string;
  opened: boolean;
  configuration: UsbConfiguration | null;
  open(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  transferOut(endpointNumber: number, data: Uint8Array): Promise<{ status: string }>;
  /** Withdraws this site's permission (Chrome 101+). */
  forget?(): Promise<void>;
};
type UsbEventListener = (event: Event & { device: UsbDevice }) => void;
type Usb = {
  getDevices(): Promise<UsbDevice[]>;
  requestDevice(options: { filters: { classCode?: number; vendorId?: number; productId?: number }[] }): Promise<UsbDevice>;
  addEventListener(type: "connect" | "disconnect", listener: UsbEventListener): void;
  removeEventListener(type: "connect" | "disconnect", listener: UsbEventListener): void;
};

const PRINTER_CLASS = 7;
const CHUNK_BYTES = 4096;

export type UsbPrinterId = { vendorId: number; productId: number; serialNumber?: string };

export class UsbPrinterError extends Error {}

function usb(): Usb | null {
  return typeof navigator !== "undefined" && "usb" in navigator ? (navigator as Navigator & { usb: Usb }).usb : null;
}

export function isUsbPrintingSupported() {
  return usb() !== null && typeof window !== "undefined" && window.isSecureContext;
}

export function describeUsbDevice(device: UsbDevice) {
  return (
    [device.manufacturerName, device.productName].filter(Boolean).join(" ") ||
    `USB printer ${device.vendorId.toString(16).padStart(4, "0")}:${device.productId.toString(16).padStart(4, "0")}`
  );
}

export function usbPrinterId(device: UsbDevice): UsbPrinterId {
  return { vendorId: device.vendorId, productId: device.productId, ...(device.serialNumber ? { serialNumber: device.serialNumber } : {}) };
}

/** Asks the user to pick a printer (must run from a click). Printers are listed first. */
export async function choosePrinter(showAllDevices = false): Promise<UsbDevice> {
  const api = usb();
  if (!api) throw new UsbPrinterError("This browser cannot reach USB printers. Use Chrome or Edge.");
  try {
    return await api.requestDevice({ filters: showAllDevices ? [] : [{ classCode: PRINTER_CLASS }] });
  } catch (error) {
    if (error instanceof Error && error.name === "NotFoundError") throw new UsbPrinterError("No printer was chosen.");
    throw error;
  }
}

const matches = (device: UsbDevice, id: UsbPrinterId) =>
  device.vendorId === id.vendorId && device.productId === id.productId && (!id.serialNumber || device.serialNumber === id.serialNumber);

/** Finds printers this site was allowed to use before, without asking: a device or null for each. */
export async function findPrinters(ids: UsbPrinterId[]): Promise<(UsbDevice | null)[]> {
  const api = usb();
  if (!api || !ids.length) return ids.map(() => null);
  const devices = await api.getDevices();
  return ids.map((id) => devices.find((device) => matches(device, id)) ?? null);
}

/** Calls `onChange` when any allowed USB device is plugged in or unplugged. Returns an unsubscribe. */
export function watchUsbDevices(onChange: () => void) {
  const api = usb();
  if (!api) return () => {};
  const listener = () => onChange();
  api.addEventListener("connect", listener);
  api.addEventListener("disconnect", listener);
  return () => {
    api.removeEventListener("connect", listener);
    api.removeEventListener("disconnect", listener);
  };
}

const endpoints = new WeakMap<UsbDevice, number>();

async function outEndpoint(device: UsbDevice) {
  const known = endpoints.get(device);
  if (known !== undefined && device.opened) return known;
  try {
    if (!device.opened) await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
  } catch (error) {
    throw new UsbPrinterError(
      `Could not open the printer (${error instanceof Error ? error.message : "unknown error"}). ` +
        "On Windows the printer's own driver can keep the browser out: use Browser print instead, or switch the printer to the WinUSB driver.",
    );
  }
  const interfaces = device.configuration?.interfaces ?? [];
  // Prefer the printer-class interface; fall back to any interface with a bulk OUT endpoint.
  const candidates = [...interfaces].sort(
    (a, b) => Number(b.alternate.interfaceClass === PRINTER_CLASS) - Number(a.alternate.interfaceClass === PRINTER_CLASS),
  );
  for (const candidate of candidates) {
    const endpoint = candidate.alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
    if (!endpoint) continue;
    try {
      if (!candidate.claimed) await device.claimInterface(candidate.interfaceNumber);
    } catch {
      continue;
    }
    endpoints.set(device, endpoint.endpointNumber);
    return endpoint.endpointNumber;
  }
  throw new UsbPrinterError("This USB device has no printer connection the browser can use. Use Browser print instead.");
}

const queues = new WeakMap<UsbDevice, Promise<unknown>>();

/**
 * Sends raw ESC/POS bytes. Jobs for one printer run one at a time, so tickets never interleave;
 * different printers print at the same time.
 */
export function printBytes(device: UsbDevice, bytes: Uint8Array): Promise<void> {
  const job = (queues.get(device) ?? Promise.resolve()).then(async () => {
    const endpoint = await outEndpoint(device);
    let sent = true;
    try {
      for (let offset = 0; offset < bytes.length && sent; offset += CHUNK_BYTES) {
        sent = (await device.transferOut(endpoint, bytes.subarray(offset, offset + CHUNK_BYTES))).status === "ok";
      }
    } catch {
      sent = false;
    }
    if (!sent) {
      endpoints.delete(device);
      throw new UsbPrinterError("The printer stopped responding. Check that it is on, has paper and the cable is in.");
    }
  });
  queues.set(
    device,
    job.catch(() => undefined),
  );
  return job;
}
