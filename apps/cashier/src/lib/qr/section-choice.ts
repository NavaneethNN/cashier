import "server-only";
import { cookies } from "next/headers";
import type { Session } from "@/lib/auth/dal";
import { qrSections, type SectionOption, sectionsToday } from "@kg/qr/section-people";
import { SECTION_COOKIE } from "./section-cookie";

/**
 * The section a QR order screen shows: the one picked on this device, else the person's section
 * today, else every section (null).
 */
export async function sectionChoice(session: Session): Promise<{ sections: SectionOption[]; section: string | null }> {
  const [sections, today, jar] = await Promise.all([qrSections(), sectionsToday(), cookies()]);
  const has = (id: string | undefined) => sections.some((s) => s.id === id);
  const picked = jar.get(SECTION_COOKIE)?.value;
  if (picked === "all") return { sections, section: null };
  if (has(picked)) return { sections, section: picked! };
  return { sections, section: today.get(session.userId)?.find(has) ?? null };
}
