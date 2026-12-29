"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { cn } from "cn";
import { SECTION_COOKIE, SECTION_COOKIE_SECONDS } from "@/lib/qr/section-cookie";
import type { SectionOption } from "@kg/qr/section-people";

function remember(id: string) {
  document.cookie = `${SECTION_COOKIE}=${id}; path=/; max-age=${SECTION_COOKIE_SECONDS}; samesite=lax`;
}

/** Which section's orders this screen shows, `all`: or every one at once. Kept on the device for the day. */
export function SectionTabs({ sections, section, all }: { sections: SectionOption[]; section: string | null; all: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (sections.length < 2) return null;
  const pick = (id: string) => {
    remember(id);
    start(() => router.refresh());
  };
  return (
    <div
      role="radiogroup"
      aria-label="Section"
      className={cn("-mx-3 flex gap-2 overflow-x-auto px-3 py-0.5 sm:mx-0 sm:px-0", pending && "opacity-60")}
      data-testid="qr-section-tabs"
    >
      {[...(all ? [{ id: "all", name: "All sections" }] : []), ...sections].map((s) => {
        const on = (section ?? "all") === s.id;
        return (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => pick(s.id)}
            className={cn(
              "h-10 shrink-0 rounded-full border px-4 text-sm font-medium",
              on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
            )}
            data-testid={`qr-section-${s.name}`}
          >
            {s.name}
          </button>
        );
      })}
    </div>
  );
}
