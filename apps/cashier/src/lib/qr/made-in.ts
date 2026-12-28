/** Where QR menu items are made (Admin → QR menu → Made in). Pure. No section picked means every section makes the item. */

/** Item id → the sections that make it. */
export type MadeIn = Record<string, string[]>;

export const sameSections = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** The choice after tapping a section: on, or off again. Taking the last one off is every section. */
export const toggleSection = (current: readonly string[], id: string): string[] => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);

/** The choices that differ from what is saved. */
export const madeInChanges = (saved: MadeIn, picked: MadeIn): MadeIn =>
  Object.fromEntries(Object.entries(picked).filter(([id, sections]) => id in saved && !sameSections(saved[id]!, sections)));

/** How many of these items have a choice (a section, or null for every section): all, some or none. */
export function chosenBy(items: readonly (readonly string[])[], id: string | null): "all" | "some" | "none" {
  const n = items.filter((sections) => (id === null ? sections.length === 0 : sections.includes(id))).length;
  return n === 0 ? "none" : n === items.length ? "all" : "some";
}
