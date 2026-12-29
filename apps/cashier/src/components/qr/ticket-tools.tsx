"use client";

import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { claimQrTicket, releaseQrTicket } from "@/actions/qr-orders";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { NativeSelect } from "@kg/ui/native-select";
import { type Kot, kotLines } from "@/lib/qr/batch-kot";
import { printerFor } from "@/lib/qr/printer-settings";
import { type TicketJob, ticketLines } from "@/lib/qr/ticket";
import type { SectionOption } from "@kg/qr/section-people";
import { PrinterSetup } from "./printer-setup";
import { TicketPaper, TicketPrintArea } from "./ticket-paper";
import { type TicketPrinter, useTicketPrinter } from "./use-ticket-printer";

/** Tickets of orders older than this aren't printed by themselves (someone turned it on late). */
const AUTO_PRINT_MINUTES = 15;
const MAX_TRIES = 3;

type TicketActions = {
  /** Opens an order's tickets (these parts of it) to print them. */
  open: (orderId: string, partNos: readonly number[]) => void;
  /** Tickets not printed yet that a receipt printer connected here prints. */
  toPrint: (orderId: string, partNos: readonly number[]) => TicketJob[];
  /** Prints them, each on one screen only. */
  printNew: (jobs: readonly TicketJob[]) => Promise<void>;
  /** Prints an Interval Mode group's KOTs, one after the other, on the printer of the section's tickets (else this computer's main one). */
  printKots: (kots: readonly Kot[], sectionKey: string) => Promise<void>;
  /** This computer prints the section's tickets by itself, and its printer is ready now. */
  printsByItself: (sectionKey: string) => boolean;
  setup: () => void;
  offline: string[];
  autoPrint: boolean;
};
const Tickets = createContext<TicketActions | null>(null);

/** Printing tickets on this screen; null for people who only view orders. */
export const useTickets = () => useContext(Tickets);

/**
 * Printing on an Orders screen: the ticket window, printing when an order is accepted, and
 * printing new orders by themselves. `jobs` are the tickets of the orders on this screen.
 */
export function TicketTools({ jobs, sections, children }: { jobs: TicketJob[]; sections: SectionOption[]; children: ReactNode }) {
  const printer = useTicketPrinter();
  const [setup, setSetup] = useState(false);
  const [shown, setShown] = useState<{ orderId: string; partNos: readonly number[] } | null>(null);
  const pick = (orderId: string, partNos: readonly number[]) => jobs.filter((j) => j.orderId === orderId && partNos.includes(j.partNo));
  const picked = shown ? pick(shown.orderId, shown.partNos) : [];
  useAutoPrint(jobs, printer);
  const actions: TicketActions = {
    open: (orderId, partNos) => setShown({ orderId, partNos }),
    toPrint: (orderId, partNos) =>
      pick(orderId, partNos).filter((j) => {
        const route = printerFor(printer.settings, j.sectionKey);
        return !j.printed && printer.printers.some((p) => p.id === route && p.kind === "usb" && p.state === "ready");
      }),
    printNew: async (list) => {
      for (const j of list) {
        try {
          const claim = await claimQrTicket({ id: j.orderId, partNo: j.partNo, once: true });
          if (!claim.ok) throw new Error(claim.error);
          if (claim.data?.print) await printOrRelease(j, () => printer.print(j.ticket, printerFor(printer.settings, j.sectionKey)!));
        } catch (e) {
          toast.error(`Ticket #${j.ticket.number} didn't print. ${e instanceof Error ? e.message : ""}`);
        }
      }
    },
    printKots: async (kots, sectionKey) => {
      const route = printerFor(printer.settings, sectionKey) ?? printer.settings.main;
      for (const k of kots) await printer.printLines((paper, options) => kotLines(k, paper, options), route);
    },
    printsByItself: (sectionKey) => {
      const route = printerFor(printer.settings, sectionKey);
      return printer.loaded && printer.settings.autoPrint && printer.printers.some((p) => p.id === route && p.state === "ready");
    },
    setup: () => setSetup(true),
    offline: printer.offline.map((p) => p.name),
    autoPrint: printer.settings.autoPrint,
  };

  return (
    <Tickets.Provider value={actions}>
      {children}
      <Dialog open={setup} onOpenChange={setSetup}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">{setup && <PrinterSetup printer={printer} sections={sections} />}</DialogContent>
      </Dialog>
      <Dialog open={picked.length > 0} onOpenChange={(o) => !o && setShown(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          {picked.length > 0 && <TicketWindow jobs={picked} printer={printer} onClose={() => setShown(null)} />}
        </DialogContent>
      </Dialog>
      <TicketPrintArea job={printer.job} />
    </Tickets.Provider>
  );
}

/** Opens the printer settings; amber while a printer this screen uses isn't connected. */
export function PrintersButton() {
  const tickets = useTickets();
  if (!tickets) return null;
  const off = tickets.offline.length > 0;
  const text = off ? "Printer offline" : tickets.autoPrint ? "Auto-print on" : "Printer";
  return (
    <Button
      size="lg"
      variant="outline"
      className={off ? "border-amber-400 bg-amber-50 text-amber-900" : undefined}
      onClick={tickets.setup}
      aria-label={off ? `Printer settings. Not connected: ${tickets.offline.join(", ")}` : `Printer settings. ${text}`}
      data-testid="qr-printers"
    >
      <Printer /> <span className="hidden sm:inline">{text}</span>
    </Button>
  );
}

/** Prints each new ticket once. The server hands a ticket to one screen; a failed print is given back and tried again. */
function useAutoPrint(jobs: TicketJob[], { settings, loaded, printers, print }: TicketPrinter) {
  const done = useRef(new Set<string>());
  const failed = useRef(new Map<string, number>());
  const busy = useRef(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!loaded || !settings.autoPrint || busy.current) return;
    const oldest = Date.now() - AUTO_PRINT_MINUTES * 60_000;
    const ready = (j: TicketJob) => {
      const route = printerFor(settings, j.sectionKey);
      return printers.some((p) => p.id === route && p.state === "ready");
    };
    const next = jobs.find((j) => j.waiting && !j.printed && !j.batched && j.createdAt > oldest && !done.current.has(jobKey(j)) && ready(j));
    if (!next) return;
    const key = jobKey(next);
    busy.current = true;
    void (async () => {
      let wait = 0;
      try {
        const claim = await claimQrTicket({ id: next.orderId, partNo: next.partNo, once: true });
        if (!claim.ok) throw new Error(claim.error);
        if (claim.data?.print) await printOrRelease(next, () => print(next.ticket, printerFor(settings, next.sectionKey)!));
        // Printed here, or another screen printed it.
        done.current.add(key);
      } catch (e) {
        const n = (failed.current.get(key) ?? 0) + 1;
        failed.current.set(key, n);
        if (n >= MAX_TRIES) done.current.add(key);
        wait = 5000;
        toast.error(`Ticket #${next.ticket.number} didn't print. ${e instanceof Error ? e.message : ""}`);
      }
      setTimeout(() => {
        busy.current = false;
        setRound((r) => r + 1);
      }, wait);
    })();
  }, [jobs, loaded, settings, printers, print, round]);
}

const jobKey = (j: TicketJob) => `${j.orderId}:${j.partNo}`;

/** A ticket that didn't come out counts as not printed again. */
async function printOrRelease(job: TicketJob, print: () => Promise<void>) {
  try {
    await print();
  } catch (e) {
    await releaseQrTicket({ id: job.orderId, partNo: job.partNo }).catch(() => undefined);
    throw e;
  }
}

/** The tickets of one order: how they will look, and printing them. */
function TicketWindow({ jobs, printer, onClose }: { jobs: TicketJob[]; printer: TicketPrinter; onClose: () => void }) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const printerOf = (j: TicketJob) => chosen[jobKey(j)] ?? printerFor(printer.settings, j.sectionKey) ?? printer.settings.main;
  const number = jobs[0]!.ticket.number;
  const printAll = async () => {
    setBusy(true);
    setError(null);
    try {
      // One after another: the print window shows one ticket at a time.
      for (const j of jobs) {
        const claim = await claimQrTicket({ id: j.orderId, partNo: j.partNo, once: false });
        if (!claim.ok) throw new Error(claim.error);
        await printOrRelease(j, () => printer.print(j.ticket, printerOf(j)));
        setSent((s) => [...s, jobKey(j)]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The ticket could not be printed.");
    } finally {
      setBusy(false);
    }
  };
  const again = sent.length > 0 || jobs.every((j) => j.printed);
  return (
    <div className="grid gap-4" data-testid="qr-tickets">
      <DialogHeader>
        <DialogTitle>{jobs.length > 1 ? `${jobs.length} tickets for #${number}` : `Ticket for #${number}`}</DialogTitle>
        <DialogDescription>{again ? "Already printed. Print again if it is lost." : "Not printed yet."}</DialogDescription>
      </DialogHeader>
      {jobs.map((j) => {
        const target = printer.printers.find((p) => p.id === printerOf(j));
        const paper = target?.paper ?? "80mm";
        return (
          <section key={jobKey(j)} className="grid gap-2">
            <NativeSelect
              aria-label={`Printer for ${j.ticket.section ?? "this ticket"}`}
              value={target?.id ?? ""}
              onChange={(e) => setChosen((c) => ({ ...c, [jobKey(j)]: e.target.value }))}
            >
              {printer.printers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.state === "ready" ? "" : " (not connected)"}
                </option>
              ))}
            </NativeSelect>
            <div className="overflow-x-auto rounded-xl border bg-muted/50 p-3">
              <div className="mx-auto w-fit bg-white p-3 shadow-sm">
                <TicketPaper lines={ticketLines(j.ticket, paper, { ascii: target?.kind === "usb" })} paper={paper} className="text-[10px] sm:text-[12px]" />
              </div>
            </div>
          </section>
        );
      })}
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button disabled={busy} onClick={printAll} data-testid="qr-ticket-print">
          <Printer /> {busy ? "Printing…" : again ? "Print again" : "Print"}
        </Button>
      </DialogFooter>
    </div>
  );
}
