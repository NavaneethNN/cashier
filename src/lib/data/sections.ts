import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sections } from "@/db/schema";
import { countsStock, SECTION_SLUG_ORDER } from "@/lib/constants";

export type SectionInfo = { id: string; name: string; slug: string; isActive: boolean };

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
    .select({ id: sections.id, name: sections.name, slug: sections.slug, isActive: sections.isActive })
    .from(sections);
  return rows.sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name));
}

/**
 * The sections where stock is counted, in canonical order: every section but the
 * cash-only ones (the Box Office). Use this for products, counts, closing and exports.
 */
export async function getStockSections(): Promise<SectionInfo[]> {
  return (await getSections()).filter((s) => countsStock(s.slug));
}

/** A section's staff-chosen counting order (product ids). */
export async function getCountOrder(sectionId: string): Promise<string[]> {
  const [row] = await db.select({ countOrder: sections.countOrder }).from(sections).where(eq(sections.id, sectionId));
  return row?.countOrder ?? [];
}
