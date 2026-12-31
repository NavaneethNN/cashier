import type { ReactNode } from "react";

/** The dialog as a sheet from the bottom of a phone, a window on anything wider (styles/sheets.css, `.guest-sheet`). */
export const SHEET = "guest-sheet flex max-h-[92dvh] flex-col gap-0 overflow-hidden rounded-[1.75rem] p-0 text-base ring-white/10 sm:max-w-md";

/** The sheet's buttons: always in view under what scrolls. */
export function SheetFooter({ children }: { children: ReactNode }) {
  return <div className="shrink-0 border-t border-white/8 px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>;
}
