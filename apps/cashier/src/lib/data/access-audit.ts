import "server-only";
import { db } from "@kg/db";
import { sections } from "@kg/db/schema";
import type { Access } from "@/lib/permissions";

/** What the audit log keeps of a role. */
export const accessAuditValue = (name: string, a: Access, sectionNames: ReadonlyMap<string, string>) => ({
  name,
  permissions: a.permissions,
  onRoster: a.onRoster,
  countsStock: a.countsStock,
  declaresCash: a.declaresCash,
  teamLeader: a.teamLeader,
  locksStock: a.locksStock,
  // Only when on, so roles saved before QR ordering keep their audit shape.
  ...(a.cancelsOrders && { cancelsOrders: true }),
  ...(a.orderSections.length > 0 && { orderSections: a.orderSections.map((id) => sectionNames.get(id) ?? "a deleted section") }),
});

/** Every section's name by id, for the audit log. */
export const loadSectionNames = async () => new Map((await db.select({ id: sections.id, name: sections.name }).from(sections)).map((s) => [s.id, s.name]));
