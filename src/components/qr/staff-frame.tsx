import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { QrAlertsButton } from "./alerts-button";

/** The frame of the staff QR order screens: back to My duties, the title, sign out. */
export function QrStaffFrame({ title, back, children }: { title: string; back: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
          <Link href={back} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" aria-label="Back">
            <ArrowLeft className="size-4" /> Back
          </Link>
          <h1 className="flex-1 truncate font-semibold">{title}</h1>
          <QrAlertsButton />
          <Brand className="hidden sm:flex" />
          <LogoutButton iconOnly />
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-4 pb-16">{children}</main>
    </div>
  );
}
