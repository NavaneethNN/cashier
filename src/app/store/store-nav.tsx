"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { ClipboardList, FileSpreadsheet, Tags } from "lucide-react";
import { cn } from "cn";

const LINKS = [
  { href: "/store", segment: null, label: "Physical opening", icon: ClipboardList },
  { href: "/store/closing", segment: "closing", label: "Stock Closing", icon: FileSpreadsheet },
  { href: "/store/categories", segment: "categories", label: "Categories", icon: Tags },
] as const;

export function StoreNav() {
  const current = useSelectedLayoutSegment();
  return (
    <nav className="-mb-px flex gap-1 overflow-x-auto [scrollbar-width:none]" aria-label="Store">
      {LINKS.map(({ href, segment, label, icon: Icon }) => {
        const active = current === segment;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm whitespace-nowrap",
              active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
