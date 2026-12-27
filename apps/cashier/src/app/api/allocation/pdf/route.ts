import type { NextRequest } from "next/server";
import { countersBySection, sheetSectionIds, teamSections } from "@/lib/allocation";
import { renderAllocationPdf } from "@/lib/allocation-pdf";
import { canEditSheet, getSession } from "@/lib/auth/dal";
import { canAllocate } from "@/lib/permissions";
import { getAllocation, getPeople } from "@/lib/data/allocation";
import { getRosterShifts } from "@/lib/data/shifts";
import { getSections } from "@/lib/data/sections";
import { formatDate, isIsoDate } from "@kg/core/dates";

/** GET ?date=YYYY-MM-DD&team=lobby|gold → a team's duty sheet as a PDF (Edit access to Duty Roster, and that team's team leaders). */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session || !canAllocate(session.access)) return new Response("Forbidden", { status: 403 });

  const date = request.nextUrl.searchParams.get("date");
  if (!isIsoDate(date)) return new Response("Invalid date", { status: 400 });

  const sections = await getSections();
  const teams = teamSections(sections);
  const team = teams.find((t) => t.section.slug === request.nextUrl.searchParams.get("team")) ?? teams[0];
  if (!team) return new Response("No team", { status: 404 });
  if (!(await canEditSheet(session, team.section.id, date))) return new Response("Forbidden", { status: 403 });
  const [allocation, shifts] = await Promise.all([getAllocation(date, team.section.id), getRosterShifts(date)]);
  if (!allocation) return new Response("No allocation for this date", { status: 404 });

  const ids = new Set<string>();
  for (const people of countersBySection(allocation.data).values()) for (const id of people) ids.add(id);
  for (const d of allocation.data.duties) for (const id of d.userIds) ids.add(id);
  for (const p of allocation.data.posts ?? []) for (const id of p.userIds) ids.add(id);
  const people = await getPeople([...ids]);
  const names = new Map([...people].map(([id, p]) => [id, p.fullName]));
  const tls = new Set([...people].filter(([, p]) => p.role === "TL").map(([id]) => id));

  const bytes = await renderAllocationPdf({
    businessDate: date,
    data: allocation.data,
    // Only the sheet's own sections: a Kitchen list left on an older sheet is not printed (the admin keeps the Kitchen's staff).
    sections: sections.filter((s) => sheetSectionIds(team.section.id, team.kind, sections).includes(s.id)).map(({ id, slug, name }) => ({ id, slug, name })),
    names,
    tls,
    shifts,
  });
  const fileName = `${formatDate(date)} - ${(sections.find((s) => s.id === allocation.data.grid.sectionId)?.name ?? "Duty")} Duty Allocation.pdf`;
  return new Response(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "Content-Disposition": `attachment; filename="${fileName.replace(/[^\w .&-]/g, "")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
