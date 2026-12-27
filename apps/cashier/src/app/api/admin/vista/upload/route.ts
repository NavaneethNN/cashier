import type { NextRequest } from "next/server";
import { getCatalog } from "@/lib/data/catalog";
import { getSession } from "@/lib/auth/dal";
import { dataAudit } from "@kg/core/audit";
import { isClosingLocked, kitchenHoldsLobbyReport, saveVistaUploadUnlessLocked } from "@/lib/data/closing";
import { isIsoDate } from "@kg/core/dates";
import { getVistaUploads } from "@/lib/data/vista";
import {
  continuityOf,
  matchReport,
  parseCostOfSalesReport,
  ReportError,
  type VistaUploadResult,
} from "@/lib/vista-report";
import { isVistaPeriod, periodInfo, previousShift } from "@/lib/vista-period";
import { isUploadSheet, sheetTitle, wrongLocation } from "@/lib/vista-sheet";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";
import { can } from "@/lib/permissions";
import { isSameOrigin } from "@/lib/same-origin";

const MAX_BYTES = 10 * 1024 * 1024;

const error = (message: string, status: number) =>
  Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );

/**
 * POST /api/admin/vista/upload
 *   (multipart: date, period = morning | evening | day, sheet = gold | lobby-lounge | kitchen, file)
 * Edit access to Stock Closing. Reads Vista's "Cost of Sales Report - Detail" (.xls or .xlsx) for the
 * location and keeps, for each Stock Closing Sheet product, its Opening, Received,
 * Sales, Wastage and Vista Closing (latest upload per date, period and sheet). The
 * file itself is not stored. The period's sheet downloads from GET /api/admin/vista.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return error("Not signed in", 401);
  if (!can(session.access, "closing", "EDIT")) return error("Forbidden", 403);
  if (!isSameOrigin(request.headers)) return error("Forbidden", 403);

  // Refuse an oversized body before reading it (the form fields add a few KB to the file).
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024) return error("The file is larger than 10 MB.", 413);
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
  if (!isUploadSheet(sheet)) return error("Unknown sheet.", 400);
  if (!isVistaPeriod(period)) return error("Choose morning, evening or full day.", 400);
  if (!(file instanceof File) || file.size === 0)
    return error("Choose the Vista report file to upload.", 400);
  if (file.size > MAX_BYTES) return error("The file is larger than 10 MB.", 400);
  if (!/\.(xls|xlsx|xlsm)$/i.test(file.name))
    return error("Upload the Vista report as an Excel file (.xls or .xlsx).", 400);

  const key = sheet;
  const location = sheetTitle(key);
  const title = `${periodInfo(period).title}: ${location}`;
  const lockedMessage = `${title} closing is locked. Unlock it to replace the Vista report.`;
  const kitchenMessage = `${periodInfo(period).title}: Kitchen closing is locked with Kitchen product figures from this Lobby report. Unlock it to replace the report.`;
  // Checked now so a locked sheet is refused before the file is read, and again when saving.
  const [locked, kitchenHolds] = await Promise.all([
    isClosingLocked(date, period, key),
    key === "lobby-lounge" ? kitchenHoldsLobbyReport(date, period) : false,
  ]);
  if (locked) return error(lockedMessage, 409);
  if (kitchenHolds) return error(kitchenMessage, 409);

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
    // Matched against every Stock Closing product (each product with a category).
    const match = matchReport(report, (await getCatalog()).products);
    if (match.notInReport.length === match.rows.length)
      return error(
        "None of the Stock Closing Sheet products is in this report. Check that it is the Cost of Sales Report for the right location.",
        400,
      );
    // Does this report follow on from the previous shift's? (Warnings only.)
    const prev = previousShift(date, period);
    const prevRows = (await getVistaUploads(prev.date)).get(`${prev.period}:${key}`)?.rows ?? null;
    const continuity = continuityOf(match.rows, prevRows);
    const refused = await saveVistaUploadUnlessLocked({
      date,
      sheet: key,
      period,
      fileName: file.name,
      rows: match.rows,
      userId: session.userId,
    });
    if (refused === "locked") return error(lockedMessage, 409);
    if (refused === "kitchen-holds-lobby") return error(kitchenMessage, 409);
    await dataAudit({
      userId: session.userId,
      action: "VISTA_UPLOADED",
      entityType: "closing_sheet",
      newValue: {
        businessDate: date,
        period: periodInfo(period).title,
        sheet: location,
        fileName: file.name.slice(0, 255),
        reportPeriod: report.reportPeriod,
        ...(continuity.noSales ? { noSales: true } : {}),
        ...(continuity.openingDiffers.length ? { openingDiffers: continuity.openingDiffers.length } : {}),
      },
    }).catch((e) => console.error("[vista upload] audit failed", e));
    const result: VistaUploadResult = {
      title,
      date,
      fileName: file.name,
      location: report.location,
      reportDate: report.reportDate,
      reportPeriod: report.reportPeriod,
      printedAt: report.printedAt,
      items: report.items.length,
      matched: match.rows.length - match.notInReport.length,
      notInReport: match.notInReport,
      mismatched: match.mismatched,
      negative: match.negative,
      stocktake: match.stocktake,
      noSales: continuity.noSales,
      previous: prevRows ? `${periodInfo(prev.period).label} ${prev.date.split("-").reverse().join("-")}` : null,
      openingDiffers: continuity.openingDiffers,
    };
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof SpreadsheetError || e instanceof ReportError) return error(e.message, 400);
    console.error("[vista upload] failed", e);
    return error("The report could not be saved. Please try again.", 500);
  }
}
