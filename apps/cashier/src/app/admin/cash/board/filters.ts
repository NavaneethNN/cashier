export type Filter = "all" | "todo" | "review" | "short" | "excess" | "locked";
export const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "todo", label: "Not submitted" },
  { id: "review", label: "To review" },
  { id: "short", label: "Short" },
  { id: "excess", label: "Excess" },
  { id: "locked", label: "Locked" },
];
