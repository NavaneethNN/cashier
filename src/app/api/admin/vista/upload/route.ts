import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { isClosingLocked } from "@/lib/data/closing";
import { saveVistaUpload } from "@/lib/data/vista";
import { isIsoDate } from "@/lib/dates";
import {
  matchReport,
  parseCostOfSalesReport,
  ReportError,
  type VistaUploadResult,
} from "@/lib/vista-report";
import { isVistaPeriod, periodInfo } from "@/lib/vista-period";
import { UPLOAD_SHEETS, VISTA_SHEETS } from "@/lib/vista-sheet";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";

const MAX_BYTES = 10 * 1024 * 1024;

const error = (message: string, status: number) =>
  Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );

/** The report's stock location must not be the other sheet's. */
function wrongLocation(sheet: (typeof UPLOAD_SHEETS)[number], location: string | null) {
  if (!location) return false;
  const loc = location.toUpperCase();
  return sheet === "gold" ? /LOBBY|LOUNGE/.test(loc) && !/GOLD/.test(loc) : /GOLD/.test(loc) && !/LOBBY|LOUNGE/.test(loc);
}

/**
 * POST /api/admin/vista/upload
 *   (multipart: date, period = morning | evening | day, sheet = gold | lobby-lounge, file)
 * Admin-only. Reads Vista's "Cost of Sales Report - Detail" (.xls or .xlsx) for the
 * location and keeps, for each Stock Closing Sheet product, its Opening, Received,
 * Sales, Wastage and Vista Closing (latest upload per date, period and sheet). The
 * file itself is not stored. The period's sheet downloads from GET /api/admin/vista.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return error("Not signed in", 401);
  if (session.role !== "ADMIN") return error("Forbidden", 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Upload the Vista report as a file.", 400);
  }
  const date = form.get("date");
  const sheet = form.get("sheet");
  const period = form.get("period");
  const file = form.get("file");
  if (typeof date !== "string" || !isIsoDate(date))
    return error("Choose a valid business date.", 400);
  if (typeof sheet !== "string" || !(UPLOAD_SHEETS as readonly string[]).includes(sheet))
    return error("Unknown sheet.", 400);
  if (!isVistaPeriod(period)) return error("Choose morning, evening or full day.", 400);
  if (!(file instanceof File) || file.size === 0)
    return error("Choose the Vista report file to upload.", 400);
  if (file.size > MAX_BYTES) return error("The file is larger than 10 MB.", 400);
  if (!/\.(xls|xlsx|xlsm)$/i.test(file.name))
    return error("Upload the Vista report as an Excel file (.xls or .xlsx).", 400);

  const key = sheet as (typeof UPLOAD_SHEETS)[number];
  const location = VISTA_SHEETS.find((s) => s.key === key)!.title;
  const title = `${periodInfo(period).title}: ${location}`;
  if (await isClosingLocked(date, period, key))
    return error(`${title} closing is locked. Unlock it to replace the Vista report.`, 409);

  try {
    const report = parseCostOfSalesReport(
      await readSpreadsheet(new Uint8Array(await file.arrayBuffer())),
    );
    if (wrongLocation(key, report.location))
      return error(
        `This report is for stock location “${report.location}”, not ${location}. Upload it in the right place.`,
        400,
      );
    if (report.reportDate && report.reportDate !== date)
      return error(
        `This report is for ${report.reportDate.split("-").reverse().join("-")}, not the chosen date. Choose that date or export the report for this one.`,
        400,
      );
    const match = matchReport(report);
    if (match.notInReport.length === match.rows.length)
      return error(
        "None of the Stock Closing Sheet products is in this report. Check that it is the Cost of Sales Report for the right location.",
        400,
      );
    await saveVistaUpload({
      date,
      sheet: key,
      period,
      fileName: file.name,
      rows: match.rows,
      userId: session.userId,
    });
    const result: VistaUploadResult = {
      title,
      date,
      fileName: file.name,
      location: report.location,
      reportDate: report.reportDate,
      printedAt: report.printedAt,
      items: report.items.length,
      matched: match.rows.length - match.notInReport.length,
      notInReport: match.notInReport,
      mismatched: match.mismatched,
      negative: match.negative,
      stocktake: match.stocktake,
    };
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof SpreadsheetError || e instanceof ReportError) return error(e.message, 400);
    throw e;
  }
}
