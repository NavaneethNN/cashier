import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { getClosingTotals, saveVistaUpload } from "@/lib/data/vista";
import { isIsoDate } from "@/lib/dates";
import { fillVistaFile, VistaFileError } from "@/lib/vista-fill";
import { MILLI, UPLOAD_SHEETS, VISTA_SHEETS } from "@/lib/vista-sheet";

const MAX_BYTES = 10 * 1024 * 1024;

const error = (message: string, status: number) =>
  Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );

/**
 * POST /api/admin/vista/fill  (multipart: date, sheet = gold | lobby-lounge, file = .xlsx)
 * Admin-only. Fills the uploaded Vista Stock Closing Sheet's "Physical Closing" column
 * with the date's closing counts (Gold: Gold; Lobby + Lounge: the two added together)
 * and returns the file, otherwise unchanged, with a report. The sheet's Vista Closing
 * figures are kept (latest upload per date and sheet) for the overall closing;
 * the file itself is not stored.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return error("Not signed in", 401);
  if (session.role !== "ADMIN") return error("Forbidden", 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Upload the Vista sheet as a file.", 400);
  }
  const date = form.get("date");
  const sheet = form.get("sheet");
  const file = form.get("file");
  if (typeof date !== "string" || !isIsoDate(date))
    return error("Choose a valid business date.", 400);
  if (
    typeof sheet !== "string" ||
    !(UPLOAD_SHEETS as readonly string[]).includes(sheet)
  )
    return error("Unknown sheet.", 400);
  if (!(file instanceof File) || file.size === 0)
    return error("Choose the Vista sheet file to upload.", 400);
  if (file.size > MAX_BYTES)
    return error("The file is larger than 10 MB.", 400);
  if (!/\.(xlsx|xlsm)$/i.test(file.name)) {
    return error(
      "Upload an Excel .xlsx file. If Vista gives an .xls file, open it in Excel and use Save As → Excel Workbook (.xlsx).",
      400,
    );
  }

  const key = sheet as (typeof UPLOAD_SHEETS)[number];
  const title = VISTA_SHEETS.find((s) => s.key === key)!.title;
  const counts = await getClosingTotals(date, key);
  if (!counts.ready) {
    return error(
      `${title}: the closing count is not submitted yet (${counts.waitingFor.join(", ")}). Upload the sheet once closing is done.`,
      409,
    );
  }
  const totals = new Map(
    [...counts.totals].map(([k, milli]) => [
      k,
      { name: counts.names.get(k) ?? k, value: milli / MILLI },
    ]),
  );

  try {
    const { buffer, report } = await fillVistaFile(
      new Uint8Array(await file.arrayBuffer()),
      totals,
    );
    // Keep the Vista Closing figures for the overall closing (Gold + Lobby + Lounge).
    if (report.hasVistaClosing) {
      await saveVistaUpload({ date, sheet: key, fileName: file.name, rows: report.vistaRows, userId: session.userId });
    }
    const dot = file.name.lastIndexOf(".");
    const base =
      file.name
        .slice(0, dot)
        .replace(/[^\w .()-]+/g, "_")
        .trim() || "Stock Closing Sheet";
    return Response.json(
      {
        fileName: `${base} - filled${file.name.slice(dot).toLowerCase()}`,
        file: buffer.toString("base64"),
        report,
        title,
        date,
        notClosed: counts.notClosed,
        staffNames: counts.staffNames,
        unmatched: counts.unmatched,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    if (e instanceof VistaFileError) return error(e.message, 400);
    throw e;
  }
}
