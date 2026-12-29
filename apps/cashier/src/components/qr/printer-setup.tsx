"use client";

import { useState } from "react";
import { Printer, Trash2, Usb } from "lucide-react";
import { cn } from "cn";
import { Button } from "@kg/ui/button";
import { DialogDescription, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { NativeSelect } from "@kg/ui/native-select";
import { Switch } from "@kg/ui/switch";
import { BROWSER_PRINTER, MAX_USB_PRINTERS, NOT_HERE } from "@/lib/qr/printer-settings";
import { NO_SECTION, type PaperWidth, type Ticket } from "@/lib/qr/ticket";
import type { SectionOption } from "@kg/qr/section-people";
import type { PrinterInfo, TicketPrinter } from "./use-ticket-printer";

const STATE_TEXT: Record<PrinterInfo["state"], string> = {
  ready: "Connected",
  searching: "Looking for it…",
  unplugged: "Not connected. Switch it on and check the USB cable.",
  unsupported: "This browser can't reach USB printers. Use Chrome or Edge on a computer.",
};

const testTicket = (name: string): Ticket => ({
  number: 0,
  target: "TEST",
  screen: name,
  when: null,
  time: "Test ticket",
  guestName: "",
  paid: true,
  section: null,
  forSection: null,
  alsoFrom: [],
  items: [{ quantity: 1, name: "If you can read this, the printer works", notes: null }],
  notes: null,
});

/** This computer's ticket printers, which one prints each section, and printing by itself. */
export function PrinterSetup({ printer, sections }: { printer: TicketPrinter; sections: SectionOption[] }) {
  const { settings, printers, update } = printer;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ ok: true, text: await task() });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  };
  const setPaper = (p: PrinterInfo, paper: PaperWidth) =>
    p.kind === "browser"
      ? update({ browser: { ...settings.browser, paper } })
      : update({ usb: settings.usb.map((x) => (x.id === p.id ? { ...x, paper } : x)) });
  const usesWindow = settings.main === BROWSER_PRINTER || Object.values(settings.sections).includes(BROWSER_PRINTER);
  const rows = [...sections.map((s) => ({ key: s.id, name: s.name })), { key: NO_SECTION, name: "Items with no section" }];

  return (
    <div className="grid gap-5" data-testid="qr-printer-setup">
      <DialogHeader>
        <DialogTitle>Ticket printers</DialogTitle>
        <DialogDescription>For this computer only. Each section&apos;s items print on their own ticket.</DialogDescription>
      </DialogHeader>
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={cn("rounded-lg p-2 text-sm", message.ok ? "bg-green-600/10" : "bg-destructive/10 text-destructive")}
        >
          {message.text}
        </p>
      )}

      <ul className="grid gap-2">
        {printers.map((p) => (
          <li key={p.id} className="grid gap-2 rounded-xl border p-3">
            <div className="flex items-center gap-2">
              {p.kind === "usb" ? <Usb className="size-4 shrink-0" aria-hidden /> : <Printer className="size-4 shrink-0" aria-hidden />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{p.name}</p>
                <p className={cn("text-xs", p.state === "ready" ? "text-muted-foreground" : "text-warning")}>
                  {p.kind === "browser" ? "Any printer installed on this computer" : STATE_TEXT[p.state]}
                </p>
              </div>
              {p.kind === "usb" && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${p.name}`}
                  disabled={busy}
                  onClick={() => run(async () => (await printer.removeUsb(p.id), `${p.name} removed.`))}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <NativeSelect className="w-32" aria-label={`Paper of ${p.name}`} value={p.paper} onChange={(e) => setPaper(p, e.target.value as PaperWidth)}>
                <option value="80mm">80 mm roll</option>
                <option value="58mm">58 mm roll</option>
              </NativeSelect>
              {p.kind === "browser" && (
                <NativeSelect
                  className="w-36"
                  aria-label="Page"
                  value={settings.browser.page}
                  onChange={(e) => update({ browser: { ...settings.browser, page: e.target.value === "a4" ? "a4" : "roll" } })}
                >
                  <option value="roll">Receipt roll</option>
                  <option value="a4">A4 sheet</option>
                </NativeSelect>
              )}
              <Button
                variant="outline"
                disabled={busy || p.state !== "ready"}
                onClick={() => run(async () => (await printer.print(testTicket(p.name), p.id), `Test ticket sent to ${p.name}.`))}
              >
                Test print
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {printer.usbSupported ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={busy || settings.usb.length >= MAX_USB_PRINTERS} onClick={() => run(() => printer.connectUsb())} data-testid="qr-printer-connect">
              <Usb /> {settings.usb.length ? "Add another USB printer" : "Connect a USB receipt printer"}
            </Button>
            <Button variant="ghost" disabled={busy || settings.usb.length >= MAX_USB_PRINTERS} onClick={() => run(() => printer.connectUsb(true))}>
              It isn&apos;t in the list
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            USB receipt printers print at once, with no window. On Windows the printer&apos;s own driver can keep the browser out: use the print window instead,
            or switch the printer to the WinUSB driver.
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Receipt printers on USB need Chrome or Edge on a computer.</p>
      )}

      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">Which printer prints what</h3>
        <label className="grid grid-cols-2 items-center gap-2 text-sm">
          <span>Main printer</span>
          <NativeSelect value={settings.main} onChange={(e) => update({ main: e.target.value })}>
            {printers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        {rows.map((r) => (
          <label key={r.key} className="grid grid-cols-2 items-center gap-2 text-sm">
            <span>{r.name}</span>
            <NativeSelect
              value={settings.sections[r.key] ?? ""}
              onChange={(e) => {
                const next = Object.fromEntries(Object.entries(settings.sections).filter(([k]) => k !== r.key));
                update({ sections: e.target.value ? { ...next, [r.key]: e.target.value } : next });
              }}
            >
              <option value="">Main printer</option>
              {printers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value={NOT_HERE}>Not on this computer</option>
            </NativeSelect>
          </label>
        ))}
      </section>

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3">
        <Switch
          className="mt-1"
          checked={settings.autoPrint}
          onCheckedChange={(on) => update({ autoPrint: on })}
          aria-label="Print new orders by themselves"
          data-testid="qr-auto-print"
        />
        <span className="text-sm">
          <span className="block font-medium">Print new orders by themselves</span>
          <span className="block text-muted-foreground">
            While this page is open, tickets of the section it shows print as orders arrive. With several screens open, each ticket prints once.
          </span>
        </span>
      </label>
      {settings.autoPrint && usesWindow && (
        <p className="rounded-lg bg-warning/10 p-2 text-xs">
          The print window opens for every ticket, unless Chrome is started with <code className="font-mono">--kiosk-printing</code>.
        </p>
      )}
    </div>
  );
}
