import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { getStockSections } from "@/lib/data/sections";
import { getMovementsBetween } from "@/lib/data/movements";
import { getEntriesWithItems } from "@/lib/data/stock";
import { daySpan, isIsoDate, MAX_RANGE_DAYS } from "@kg/core/dates";
import { buildClosingWorkbook, exportFileName } from "@/lib/excel";
import { can } from "@/lib/permissions";

/**
 * GET /api/admin/export?from=YYYY-MM-DD&to=YYYY-MM-DD[&section=slug]
 * Read access to Stock Closing: Excel download of closing balances.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (!can(session.access, "closing")) return Response.json({ error: "Forbidden" }, { status: 403 });

  const params = request.nextUrl.searchParams;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? from;
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) {
    return Response.json({ error: "Provide valid from/to dates (YYYY-MM-DD)" }, { status: 400 });
  }
  if (daySpan(from, to) > MAX_RANGE_DAYS) {
    return Response.json({ error: `Date range is limited to ${MAX_RANGE_DAYS} days` }, { status: 400 });
  }

  const allSections = await getStockSections();
  const slug = params.get("section");
  const section = slug ? allSections.find((s) => s.slug === slug) : undefined;
  if (slug && !section) return Response.json({ error: "Unknown section" }, { status: 400 });
  const sections = section ? [section] : allSections;

  const [entries, movements] = await Promise.all([
    getEntriesWithItems(
      from,
      to,
      sections.map((s) => s.id),
    ),
    getMovementsBetween(from, to),
  ]);
  const buffer = await buildClosingWorkbook({ from, to, sections, entries, movements });
  const filename = exportFileName(from, to, section);

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
