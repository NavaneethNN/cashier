"use client";

import type { ReactNode } from "react";
import { type LucideIcon, Phone, UserRound } from "lucide-react";

/** Who the order is for: their name (needed) and a mobile number (optional). */
export function GuestDetails({
  name,
  onName,
  phone,
  onPhone,
}: {
  name: string;
  onName: (name: string) => void;
  phone: string;
  onPhone: (phone: string) => void;
}) {
  return (
    <section className="divide-y divide-white/8 overflow-hidden rounded-2xl bg-card">
      <DetailRow icon={UserRound} label="Your name" part="name">
        <input
          value={name}
          onChange={(e) => onName(e.target.value)}
          maxLength={60}
          autoComplete="given-name"
          enterKeyHint="done"
          placeholder="Who is it for?"
          className={PLAIN}
          data-testid="guest-name"
        />
      </DetailRow>
      <DetailRow icon={Phone} label="Mobile (optional), only if we need to reach you">
        <input
          value={phone}
          onChange={(e) => onPhone(e.target.value)}
          maxLength={20}
          inputMode="tel"
          placeholder="Add a number"
          autoComplete="tel"
          className={PLAIN}
          data-testid="guest-phone"
        />
      </DetailRow>
    </section>
  );
}

/** An input that is part of a DetailRow: the row is its box. */
const PLAIN = "block h-6 w-full bg-transparent p-0 text-base leading-6 font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground/70";

function DetailRow({ icon: Icon, label, part, children }: { icon: LucideIcon; label: string; part?: string; children: ReactNode }) {
  return (
    <label className="group flex min-h-16 cursor-text items-center gap-4 px-4 py-2.5 transition-colors duration-200 focus-within:bg-white/4" data-part={part}>
      <Icon className="size-5 shrink-0 text-muted-foreground transition-colors group-focus-within:text-(--highlight)" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-5 text-muted-foreground transition-colors group-focus-within:text-(--highlight)">{label}</span>
        {children}
      </span>
    </label>
  );
}
