import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { sheetRows } from "@/lib/closing-sheet";
import { getClosingPeriod } from "@/lib/data/closing";
import { isIsoDate } from "@/lib/dates";
import { buildStockSheet, stockSheetFileName } from "@/lib/stock-sheet";
import { isVistaPeriod } from "@/lib/vista-period";
import { SHEET_GROUPS } from "@/lib/vista-products";
import { isUploadSheet } from "@/lib/vista-sheet";
import { editsClosing } from "@/lib/roles";

/**
 * GET /api/admin/vista?date=YYYY-MM-DD&period=morning|evening|day[&sheet=gold|lobby-lounge|kitchen]
 * Admin, duty officer or store person: download of a Stock Closing Sheet (the template format), filled per the
 * closing guide: Opening, Received, Wastage, Sales and Vista Closing from Vista,
 * Physical Closing from the staff closing counts, with the template's Total and
 * Variance formulas. With `sheet`, one location (Gold; Lobby with Lounge; Kitchen, with
 * its own report and the Lobby report's figures for its products); without it, the
 * overall sheet (every report and the Gold + Lobby + Lounge + Kitchen counts added).
 * Needs the report(s) or at least one submitted closing
 * count; the other part stays blank. A section still counting is named in the title, and
 * its counts are added once it submits. Physical Closing includes the admin's adjustments
 * made on the Stock Closing table; a locked sheet downloads exactly as it was locked.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (!editsClosing(session.role)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? "";
  if (!isIsoDate(date))
    return Response.json({ error: "Provide a valid date (YYYY-MM-DD)" }, { status: 400 });
  const period = params.get("period");
  if (!isVistaPeriod(period)) return Response.json({ error: "Unknown period" }, { status: 400 });
  const which = params.get("sheet");
  if (which !== null && !isUploadSheet(which)) return Response.json({ error: "Unknown sheet" }, { status: 400 });

  const data = await getClosingPeriod(date, period);
  const info = data.period;
  const loc = which ? data.locations.find((l) => l.key === which)! : null;
  // The sheet's own products in its order (the Kitchen's as on the Kitchen sheet); Overall: every product.
  const rows = loc ? sheetRows(SHEET_GROUPS[loc.key], loc.rows) : sheetRows(SHEET_GROUPS.overall, data.overall.rows);
  const hasVista = loc ? loc.vistaIn : data.overall.withVista;
  const counted = loc ? loc.counted : data.locations.flatMap((l) => l.counted);
  const title = loc ? `${info.title}: ${loc.title}` : `${info.title}: overall`;
  if (!hasVista && counted.length === 0) {
    const waiting = loc ? loc.waitingFor : data.locations.flatMap((l) => l.waitingFor);
    return new Response(
      `${title}: upload the Vista report${loc ? "" : "s"} or submit a closing count first (waiting for ${waiting.join(", ")}).`,
      {
        status: 409,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
      },
    );
  }

  const buffer = await buildStockSheet({
    sheetName: loc ? loc.title : info.label,
    location: loc ? loc.location : data.overall.location,
    shift: info.label,
    date,
    staffNames: loc ? loc.staffNames : data.overall.staffNames,
    rows,
    carry: loc ? loc.carry : data.overall.carry.length > 0,
  });
  const fileTitle = loc ? `${loc.title} ${info.label}` : `Overall ${info.label}`;
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${stockSheetFileName(fileTitle, date)}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
