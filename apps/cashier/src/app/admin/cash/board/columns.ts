/**
 * The table shows when the list itself has room for it (@5xl, 64rem), not the window: the sidebar takes part of that.
 * The smallest widths here, with the gaps and padding, must add up to 64rem or less, or the last column sticks out.
 */
export const COLS =
  "@5xl:grid-cols-[minmax(9rem,1.6fr)_minmax(5.75rem,1fr)_minmax(6rem,1fr)_minmax(6.5rem,0.9fr)_minmax(5.75rem,1fr)_minmax(6rem,1fr)_minmax(6.5rem,0.9fr)_minmax(6.5rem,0.9fr)_5.5rem]";
/** Without room for the table: one line each for cash and card (label | declared | Vista | difference). */
export const SIDE = "grid grid-cols-[2.25rem_minmax(0,1.1fr)_minmax(0,1fr)_5.75rem] items-center gap-1.5 @5xl:contents";
