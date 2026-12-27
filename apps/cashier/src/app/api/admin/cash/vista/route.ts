import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { applyVistaCash, planVistaCash } from "@/lib/data/vista-cash";
import { addDays, getBusinessDate, isIsoDate } from "@kg/core/dates";
import { can } from "@/lib/permissions";
import { isSameOrigin } from "@/lib/same-origin";
import { parseShiftSummary, ShiftSummaryError } from "@/lib/vista-cash";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";

const MAX_BYTES = 10 * 1024 * 1024;
const NO_STORE = { "Cache-Control": "private, no-store" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers: NO_STORE });
const day = (d: string) => d.split("-").reverse().join("-");

/**
 * POST /api/admin/cash/vista   (multipart: date, file, apply = "1" to save)
 * Edit access to Cash & Card. Reads Vista's Cashier Shift Summary (.xls or .xlsx) for a business
 * date and fills each matched staff member's Vista cash (Cash) and card (Credit
 * Card + PAYTMEDCWL). Without apply it only returns what would change. The file
 * itself is not stored.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return error("Not signed in", 401);
  if (!can(session.access, "cash", "EDIT")) return error("Forbidden", 403);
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
  const file = form.get("file");
  const apply = form.get("apply") === "1";
  if (typeof date !== "string" || !isIsoDate(date) || date > getBusinessDate()) return error("Choose a valid business date.", 400);
  if (!(file instanceof File) || file.size === 0) return error("Choose the Cashier Shift Summary file.", 400);
  if (file.size > MAX_BYTES) return error("The file is larger than 10 MB.", 400);
  if (!/\.(xls|xlsx|xlsm)$/i.test(file.name)) return error("Upload the report as an Excel file (.xls or .xlsx).", 400);

  try {
    const summary = parseShiftSummary(await readSpreadsheet(new Uint8Array(await file.arrayBuffer())));
    if (summary.from !== date)
      return error(`This report starts on ${day(summary.from)}, not ${day(date)}. Choose that date or export the report for this one.`, 400);
    if (summary.to > addDays(date, 1)) return error(`This report covers more than one day (${summary.period}). Export it for a single business day.`, 400);
    const plan = await planVistaCash(summary, date, file.name, session.userId);
    return Response.json(apply ? await applyVistaCash(plan, session.userId) : plan, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof ShiftSummaryError || e instanceof SpreadsheetError) return error(e.message, 400);
    console.error("Vista cash upload failed", e);
    return error("The report could not be processed. Try again.", 500);
  }
}
