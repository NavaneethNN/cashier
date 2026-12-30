import { glide } from "@/lib/motion";

/** The id of a category's section on the page. */
export const sectionId = (c: { id: string }) => `menu-${c.id}`;

/** Scrolls to a category's section, under the sticky search bar. */
export function goTo(c: { id: string }) {
  // After a sheet or the search has closed, and the page is back.
  setTimeout(() => document.getElementById(sectionId(c))?.scrollIntoView({ behavior: glide(), block: "start" }), 60);
}
