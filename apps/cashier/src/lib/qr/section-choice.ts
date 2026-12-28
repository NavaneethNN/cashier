import "server-only";
import { cookies } from "next/headers";
import type { Session } from "@/lib/auth/dal";
import { orderSections } from "@/lib/auth/qr";
import { orderSectionsToday, qrSections, type SectionOption } from "@kg/qr/section-people";
import { SECTION_COOKIE } from "./section-cookie";

export const NO_SECTION_TODAY = "You have no section with QR orders today. If that is wrong, ask the admin to check the Duty Roster and your role.";

export type SectionChoice = {
  /** The sections this person can switch between. */
  sections: SectionOption[];
  /** The one shown; null with `all`: every section. */
  section: string | null;
  /** May look at every section at once (the office). */
  all: boolean;
};

/**
 * The section a QR order screen shows: the one picked on this device, else the person's section
 * today, else every section. Floor staff only ever get the sections they are in today; with none
 * that has QR orders, `sections` is empty and nothing is shown.
 */
export async function sectionChoice(session: Session): Promise<SectionChoice> {
  const [every, scope, today, jar] = await Promise.all([qrSections(), orderSections(session), orderSectionsToday(), cookies()]);
  const all = scope === null;
  const sections = all ? every : every.filter((s) => scope.includes(s.id));
  const has = (id: string | undefined) => sections.some((s) => s.id === id);
  const picked = jar.get(SECTION_COOKIE)?.value;
  if (has(picked)) return { sections, section: picked!, all };
  if (all && picked === "all") return { sections, section: null, all };
  const own = today.get(session.userId)?.find(has) ?? null;
  return { sections, section: own ?? (all ? null : (sections[0]?.id ?? null)), all };
}
