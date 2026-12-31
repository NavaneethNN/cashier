/** A part of the checkout that still needs the guest, and what the Pay button says until it is done. */
export type Todo = { part: "cart" | "seat" | "name"; label: string };

/** What is still missing. Until it is there the button says so, and goes to it instead of paying. */
export function whatsMissing({ soldOut, needsSeat, seat, name }: { soldOut: boolean; needsSeat: boolean; seat: string; name: string }): Todo | null {
  return soldOut
    ? { part: "cart", label: "Remove what sold out" }
    : needsSeat && !seat
      ? { part: "seat", label: "Pick your seat" }
      : !name.trim()
        ? { part: "name", label: "Add your name" }
        : null;
}
