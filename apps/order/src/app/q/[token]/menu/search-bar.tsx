"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { cravings } from "@/lib/menu";
import type { GuestMenu } from "@kg/qr/orders";

/** Words for the search's hint, one after another: what the menu has. */
function hintWords(menu: GuestMenu): string[] {
  const words = [...cravings(menu, 6), ...menu.map((c) => c.name)];
  return [...new Set(words)].slice(0, 8);
}

/** The search bar on the page: a button that opens the search, with a hint that changes word by word, a few times. */
export function SearchBar({ menu, onOpen }: { menu: GuestMenu; onOpen: () => void }) {
  const words = useMemo(() => hintWords(menu), [menu]);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (words.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Goes through the words twice, then rests on the first: nothing keeps moving while the film is on.
    const timer = setInterval(() => setN((x) => (x + 1 >= words.length * 2 ? (clearInterval(timer), 0) : x + 1)), 2600);
    return () => clearInterval(timer);
  }, [words]);
  const word = words[n % Math.max(1, words.length)];
  return (
    <button
      type="button"
      className="raised flex h-12 min-w-0 flex-1 items-center gap-3 rounded-2xl px-4 text-left"
      onClick={onOpen}
      aria-label="Search the menu"
      data-testid="guest-search"
    >
      <Search className="size-5 shrink-0 text-(--highlight)" strokeWidth={2.5} aria-hidden />
      <span className="min-w-0 flex-1 truncate text-[15px] text-muted-foreground" aria-hidden>
        Search{" "}
        {word && (
          <span key={word} className="hint">
            &ldquo;{word.toLowerCase()}&rdquo;
          </span>
        )}
      </span>
    </button>
  );
}
