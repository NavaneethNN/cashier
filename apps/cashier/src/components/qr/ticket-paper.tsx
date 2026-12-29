"use client";

import { createPortal } from "react-dom";
import { type PaperWidth, PAPER_COLUMNS, type TicketLine } from "@/lib/qr/ticket";
import type { BrowserJob } from "./use-ticket-printer";

/** A ticket as the printer prints it: sized in character widths, so lines break in the same places. */
export function TicketPaper({ lines, paper, className }: { lines: TicketLine[]; paper: PaperWidth; className?: string }) {
  return (
    <div className={className} style={{ color: "#000", fontFamily: "'Courier New', Courier, monospace", width: `${PAPER_COLUMNS[paper]}ch`, lineHeight: 1.3 }}>
      {lines.map((l, i) => (
        <div
          key={i}
          style={{
            textAlign: l.center ? "center" : "left",
            fontWeight: l.bold ? 700 : 400,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            ...(l.large && { fontSize: "2em", lineHeight: 1.15 }),
          }}
        >
          {l.text || " "}
        </div>
      ))}
    </div>
  );
}

function printCss({ paper, page }: BrowserJob) {
  const printable = paper === "58mm" ? 48 : 72; // mm a thermal head prints across
  return `
    #qr-ticket-print { display: none; }
    @media print {
      @page { ${page === "a4" ? "size: A4 portrait; margin: 10mm;" : "margin: 0;"} }
      html, body { margin: 0 !important; padding: 0 !important; height: auto !important; min-height: 0 !important; background: #fff !important; }
      body > :not(#qr-ticket-print) { display: none !important; }
      #qr-ticket-print {
        display: block !important; width: ${paper}; box-sizing: border-box;
        padding: 2mm ${(Number.parseInt(paper, 10) - printable) / 2}mm 4mm;
        font-size: ${(printable / PAPER_COLUMNS[paper] / 0.6).toFixed(3)}mm;
        -webkit-print-color-adjust: exact; print-color-adjust: exact;
      }
    }`;
}

/**
 * The ticket (or KOT) for the browser's print window. It sits directly in <body>, so everything else can be
 * taken out of the printed page and the paper is only as long as the ticket.
 */
export function TicketPrintArea({ job }: { job: BrowserJob | null }) {
  if (!job || typeof document === "undefined") return null;
  return createPortal(
    <div id="qr-ticket-print">
      {/* Made from two fixed choices: nothing anyone typed gets in here. */}
      <style dangerouslySetInnerHTML={{ __html: printCss(job) }} />
      <TicketPaper lines={job.render(job.paper, { ascii: false })} paper={job.paper} />
    </div>,
    document.body,
  );
}
