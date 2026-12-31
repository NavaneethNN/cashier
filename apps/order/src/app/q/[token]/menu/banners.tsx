"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { CategoryArt } from "@/components/category-icon";
import { fromPrice, photoOf } from "@/lib/menu-layout";
import { photoUrl } from "@/lib/menu-items";
import { formatRupeesShort } from "@kg/core/cash";
import type { GuestMenu } from "@kg/qr/orders";
import { goTo } from "./scroll";

/**
 * Banners at the top, one per category that has a photo, swiped sideways with dots under them. They change by
 * themselves a few times when the page opens and then rest; a touch stops them.
 */
export function Banners({ menu }: { menu: GuestMenu }) {
  // Categories with a photo first; the rest show their art.
  const slides = menu
    .filter((c) => c.items.some((i) => i.isAvailable))
    .sort((a, b) => Number(!photoOf(a)) - Number(!photoOf(b)))
    .slice(0, 5);
  const rail = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  const touched = useRef(false);
  useEffect(() => {
    if (slides.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let turns = 0;
    const timer = setInterval(() => {
      const el = rail.current;
      if (!el || touched.current || ++turns > slides.length * 2) return clearInterval(timer);
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % slides.length;
      el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
    }, 4500);
    return () => clearInterval(timer);
  }, [slides.length]);
  if (slides.length === 0)
    return (
      <div className="px-4 pt-3">
        <div className="banner-plain rounded-3xl px-5 py-6">
          <p className="caps text-(--highlight)!">Snacks to your seat</p>
          <p className="font-headline mt-2 text-[1.75rem]">Skip the queue</p>
          <p className="mt-1 text-[15px] text-foreground/80">Order here, pay by UPI, and enjoy the show.</p>
        </div>
      </div>
    );
  return (
    <div className="pt-3" data-testid="guest-banners">
      <ul
        ref={rail}
        className="rail snap-mandatory"
        style={{ scrollPaddingInline: 0 }}
        onPointerDown={() => (touched.current = true)}
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        aria-roledescription="carousel"
      >
        {slides.map((c, n) => (
          <li key={c.id} className="w-full shrink-0 px-4" aria-roledescription="slide" aria-label={`${n + 1} of ${slides.length}`}>
            <button type="button" className="press relative block h-44 w-full overflow-hidden rounded-3xl text-left" onClick={() => goTo(c)}>
              {photoOf(c) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photoUrl(photoOf(c)!)}
                  alt=""
                  className="dim absolute inset-y-0 right-0 h-full w-3/4 object-cover"
                  loading={n === 0 ? "eager" : "lazy"}
                />
              ) : (
                <CategoryArt name={c.name} className="absolute inset-0" icon="size-20 translate-x-[5.5rem]" />
              )}
              <span className="banner-wash absolute inset-0" aria-hidden />
              <span className="relative flex h-full max-w-[62%] flex-col justify-center px-5">
                <span className="caps text-(--highlight)!">{n === 0 ? "To your seat" : `${c.items.length} to choose from`}</span>
                <span className="font-headline mt-1.5 line-clamp-2 text-[1.625rem]">{c.name}</span>
                <span className="mt-1 text-[15px] font-semibold text-foreground/85 tabular-nums">From {formatRupeesShort(fromPrice(c))}</span>
                <span className="mt-3 flex w-fit items-center gap-1 rounded-full bg-white/12 py-1.5 pr-2.5 pl-3.5 text-[13px] font-extrabold text-foreground ring-1 ring-white/15 backdrop-blur-sm">
                  Order now <ChevronRight className="size-4" strokeWidth={3} />
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {slides.length > 1 && (
        <div className="mt-2.5 flex justify-center gap-1.5" aria-hidden>
          {slides.map((c, n) => (
            <span key={c.id} className={cn("h-1.5 rounded-full transition-all duration-300", n === at ? "w-5 bg-(--highlight)" : "w-1.5 bg-white/25")} />
          ))}
        </div>
      )}
    </div>
  );
}
