"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, User } from "lucide-react";
import { LogoutButton } from "@/components/logout-button";
import { formatTime } from "@kg/core/dates";
import { useNow } from "./wait-time";

/** The full-width frame of the staff Orders screen: back, live, clock, who is signed in, `tools`, sign out. */
export function QrStaffFrame({
  back,
  name,
  live = false,
  tools,
  children,
}: {
  back: string;
  name: string;
  live?: boolean;
  tools?: ReactNode;
  children: ReactNode;
}) {
  const now = useNow();
  return (
    <div className="flex flex-1 flex-col bg-muted/50">
      <header className="sticky top-0 z-30 border-b bg-card">
        <div className="flex flex-wrap items-center gap-1 px-3 py-3 sm:gap-3 sm:px-6">
          <Link href={back} className="flex size-11 shrink-0 items-center justify-center rounded-md border hover:bg-muted" aria-label="Back">
            <ArrowLeft className="size-5" />
          </Link>
          <div className="flex-1">
            <h1 className="text-xl leading-tight font-bold">Orders</h1>
            {live && (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <span className="size-2.5 animate-pulse rounded-full bg-emerald-500" aria-hidden /> Live
              </p>
            )}
          </div>
          {now !== null && <span className="hidden text-2xl font-bold tabular-nums md:block">{formatTime(new Date(now))}</span>}
          <span className="hidden items-center gap-2 rounded-md border bg-muted/50 px-3 py-2 font-semibold lg:inline-flex">
            <User className="size-5 text-muted-foreground" aria-hidden /> {name}
          </span>
          {/* Kept together: where they don't fit beside the title, phones give them a line of their own. */}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1 sm:contents">
            {tools}
            <LogoutButton iconOnly />
          </div>
        </div>
      </header>
      <main className="flex flex-1 flex-col gap-3 p-3 pb-24 sm:p-4 lg:gap-4 lg:p-6">{children}</main>
    </div>
  );
}
