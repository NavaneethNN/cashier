import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@kg/db";
import { sections } from "@kg/db/schema";
import { SECTION_SLUG_ORDER } from "@/lib/constants";

export type SectionInfo = { id: string; name: string; slug: string; isActive: boolean; countsStock: boolean; declaresCash: boolean };

export const SECTIONS_TAG = "sections";

function rank(slug: string): number {
  const i = (SECTION_SLUG_ORDER as readonly string[]).indexOf(slug);
  return i === -1 ? SECTION_SLUG_ORDER.length : i;
}

/** All sections in canonical order. Rarely changes, so cached until a section is edited. */
export async function getSections(): Promise<SectionInfo[]> {
  "use cache";
  cacheTag(SECTIONS_TAG);
  cacheLife("days");
  const rows = await db
    .select({
      id: sections.id,
      name: sections.name,
      slug: sections.slug,
      isActive: sections.isActive,
      countsStock: sections.countsStock,
      declaresCash: sections.declaresCash,
    })
    .from(sections);
  return rows.sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name));
}

/**
 * The sections where stock is counted (Admin → Sections), in canonical order: every
 * section but the Box Office to start with. Use this for products, counts, closing and exports.
 */
export async function getStockSections(): Promise<SectionInfo[]> {
  return (await getSections()).filter((s) => s.countsStock);
}

/** A section's staff-chosen counting order (product ids). */
export async function getCountOrder(sectionId: string): Promise<string[]> {
  const [row] = await db.select({ countOrder: sections.countOrder }).from(sections).where(eq(sections.id, sectionId));
  return row?.countOrder ?? [];
}
