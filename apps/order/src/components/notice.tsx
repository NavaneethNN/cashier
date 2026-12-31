import type { ReactNode } from "react";
import { Brand } from "./brand";

/** A page that only says something: ordering is closed, or the link is wrong. `children`: what the guest can still do. */
export function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="guest-light flex flex-1 flex-col items-center justify-center px-6 pb-[8vh] text-center" data-testid="qr-closed">
      <div className="flex w-full flex-col items-center justify-center">
        <Brand className="rise" />
        <h1 className="font-headline rise mt-5 max-w-72 text-[2.5rem] [--i:1]">{title}</h1>
        <p className="rise mt-4 max-w-64 leading-7 text-balance text-foreground/80 [--i:2]">{text}</p>
        {children && <div className="rise mt-8 [--i:3]">{children}</div>}
      </div>
    </div>
  );
}
