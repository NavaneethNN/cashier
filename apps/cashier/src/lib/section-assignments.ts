/**
 * Which products each section counts ("shown" in that section).
 *
 * Pure helpers shared by the admin grid (client) and the save action (server):
 * a pair is identified by `sectionId:productId`, and an edit is the desired
 * state of the pairs the admin touched.
 */

export type PairKey = `${string}:${string}`;

/** The desired state of the pairs an admin changed: key → shown. */
export type AssignmentEdits = Record<PairKey, boolean>;

export type AssignmentChange = { sectionId: string; productId: string; shown: boolean };

export const pairKey = (sectionId: string, productId: string): PairKey => `${sectionId}:${productId}`;

/** Every shown pair, from the products' current section lists. */
export function shownPairs(products: readonly { id: string; sectionIds: readonly string[] }[]): Set<PairKey> {
  const set = new Set<PairKey>();
  for (const p of products) for (const s of p.sectionIds) set.add(pairKey(s, p.id));
  return set;
}

/** Edits that still differ from `current` (drops ones already saved, here or elsewhere). */
export function pendingEdits(current: ReadonlySet<PairKey>, edits: AssignmentEdits): AssignmentEdits {
  const out: AssignmentEdits = {};
  for (const [key, shown] of Object.entries(edits) as [PairKey, boolean][]) {
    if (current.has(key) !== shown) out[key] = shown;
  }
  return out;
}

/** Edits as a change list for the save action. */
export function toChanges(edits: AssignmentEdits): AssignmentChange[] {
  return (Object.entries(edits) as [PairKey, boolean][]).map(([key, shown]) => {
    const [sectionId, productId] = key.split(":");
    return { sectionId, productId, shown };
  });
}

export type SectionPlan = { sectionId: string; show: string[]; hide: string[] };

/**
 * Groups the changes that are needed, per section, skipping those already in
 * the requested state (so a stale or repeated save is harmless). Sections come
 * in the order first seen; product ids keep the order given.
 */
export function planAssignments(current: ReadonlySet<PairKey>, changes: readonly AssignmentChange[]): SectionPlan[] {
  const plans = new Map<string, SectionPlan>();
  const seen = new Set<PairKey>();
  for (const { sectionId, productId, shown } of changes) {
    const key = pairKey(sectionId, productId);
    if (seen.has(key)) continue;
    seen.add(key);
    if (current.has(key) === shown) continue;
    let plan = plans.get(sectionId);
    if (!plan) plans.set(sectionId, (plan = { sectionId, show: [], hide: [] }));
    (shown ? plan.show : plan.hide).push(productId);
  }
  return [...plans.values()];
}
