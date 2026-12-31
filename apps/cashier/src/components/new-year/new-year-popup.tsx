"use client";

import { Dialog } from "@base-ui/react/dialog";
import { HeartIcon, PartyPopperIcon, SmileIcon, SparklesIcon, XIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { type CSSProperties, useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand";
import { newYearButtonOn } from "@/lib/new-year";
import s from "./new-year.module.css";

type Props = {
  /** Browser key for "closed today" (lib/new-year.ts newYearKey). */
  storageKey: string;
  /** Today in India, YYYY-MM-DD. */
  today: string;
  /** First name to greet, or "" for none. */
  name: string;
  /** The admin account: thanked for leading the team. */
  leader: boolean;
  year: number;
};

/** Spark colours for the fireworks: gold, warm white and a soft rose. */
const BURSTS = [
  { left: "14%", top: "34%", c: "#ffd56b", r: 38, d: 0 },
  { left: "84%", top: "52%", c: "#fff3c4", r: 40, d: 0.9 },
  { left: "74%", top: "78%", c: "#ffb3a1", r: 30, d: 1.7 },
  { left: "24%", top: "82%", c: "#ffe08a", r: 26, d: 2.3 },
];
const STARS = [
  { left: "8%", top: "12%", size: 10, d: 0 },
  { left: "32%", top: "8%", size: 8, d: 0.6 },
  { left: "62%", top: "14%", size: 12, d: 1.2 },
  { left: "93%", top: "58%", size: 9, d: 0.3 },
  { left: "5%", top: "62%", size: 8, d: 1.8 },
  { left: "44%", top: "90%", size: 7, d: 2.1 },
];
const CONFETTI_COLOURS = ["#b0221b", "#f5b301", "#fbbf24", "#e11d48", "#fb7185", "#f59e0b", "#0ea5e9"];

/** Fixed, varied confetti (no random numbers, so server and browser agree). */
const CONFETTI = Array.from({ length: 42 }, (_, i) => {
  const n = (i * 37) % 100;
  return {
    left: `${(i * 23.7) % 100}%`,
    w: 6 + (i % 3) * 2,
    h: i % 4 === 0 ? 6 : 12 + (i % 3) * 2,
    c: CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
    t: 3.2 + (n % 5) * 0.45,
    d: (n % 12) * 0.12,
    x: ((i % 2 ? 1 : -1) * (20 + (n % 6) * 12)) | 0,
    spin: 360 + (n % 4) * 180,
  };
});

const WISHES = [
  { icon: HeartIcon, label: "Health" },
  { icon: SmileIcon, label: "Happiness" },
  { icon: SparklesIcon, label: "Success" },
];

/**
 * A warm Happy New Year card for everyone who signs in. It opens on its own once a day per person
 * and closes with the button, the X, Escape or a tap outside; closing it is remembered for the day.
 * A floating button at the bottom right opens it again (lib/new-year.ts says on which pages).
 */
export function NewYearPopup({ storageKey, today, name, leader, year }: Props) {
  const [open, setOpen] = useState(false);
  // The button waits until we know whether the card opens by itself, so it doesn't flash first.
  const [ready, setReady] = useState(false);
  const path = usePathname();

  useEffect(() => {
    let seen = false;
    try {
      seen = window.localStorage.getItem(storageKey) === today;
    } catch {
      // Private browsing without storage: show it; closing then lasts until the page is reloaded.
    }
    // Let the page settle first, so the card arrives as a moment of its own.
    const timer = window.setTimeout(
      () => {
        if (!seen) setOpen(true);
        setReady(true);
      },
      seen ? 0 : 450,
    );
    return () => window.clearTimeout(timer);
  }, [storageKey, today]);

  const close = (next: boolean) => {
    if (next) return;
    setOpen(false);
    try {
      window.localStorage.setItem(storageKey, today);
    } catch {
      // Nothing to remember it in.
    }
  };

  return (
    <>
      {ready && !open && newYearButtonOn(path) && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open the New Year wishes"
          data-testid="new-year-button"
          className={`${s.fab} group fixed right-4 bottom-[calc(var(--work-bar)+max(1rem,env(safe-area-inset-bottom)))] z-[35] flex items-center print:hidden sm:right-6 sm:bottom-[calc(var(--work-bar)+1.5rem)]`}
        >
          <span
            className={`${s.fabLabel} pointer-events-none mr-2 hidden rounded-full bg-neutral-900/90 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-white shadow-lg sm:block`}
          >
            New Year wishes
          </span>
          <span className="relative grid size-15 place-items-center">
            <span aria-hidden className={s.fabGlow} />
            <span aria-hidden className={s.fabRing} />
            <span className={`${s.fabCore} relative grid size-[3.25rem] place-items-center rounded-full text-amber-200`}>
              <PartyPopperIcon className={`${s.fabIcon} size-6`} aria-hidden />
            </span>
            <span
              aria-hidden
              className="absolute -top-1.5 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-b from-amber-200 to-amber-400 px-1.5 py-px text-[10px] leading-tight font-extrabold text-red-900 shadow ring-2 ring-white"
            >
              {year}
            </span>
            <span aria-hidden className={`${s.fabSpark} ${s.fabSpark1}`}>
              ✦
            </span>
            <span aria-hidden className={`${s.fabSpark} ${s.fabSpark2}`}>
              ✦
            </span>
          </span>
        </button>
      )}
      <Dialog.Root open={open} onOpenChange={close}>
        <Dialog.Portal>
          <Dialog.Backdrop className={`${s.backdrop} fixed inset-0 z-50 bg-black/50 backdrop-blur-[3px] print:hidden`} />
          {open && (
            <div aria-hidden className={`${s.confettiLayer} pointer-events-none fixed inset-0 z-[60] overflow-hidden print:hidden`}>
              {CONFETTI.map((p, i) => (
                <span
                  key={i}
                  className={s.confetti}
                  style={
                    {
                      left: p.left,
                      "--w": `${p.w}px`,
                      "--h": `${p.h}px`,
                      "--c": p.c,
                      "--t": `${p.t}s`,
                      "--d": `${p.d}s`,
                      "--x": `${p.x}px`,
                      "--s": `${p.spin}deg`,
                    } as CSSProperties
                  }
                />
              ))}
            </div>
          )}
          <Dialog.Popup
            data-testid="new-year-popup"
            className={`${s.popup} fixed inset-0 z-50 m-auto flex h-fit max-h-[calc(100dvh-2rem)] w-[min(27rem,calc(100%-2rem))] flex-col overflow-y-auto overscroll-contain rounded-[1.75rem] bg-card text-card-foreground shadow-2xl ring-1 ring-black/5 outline-none print:hidden`}
          >
            <div
              className={`${s.banner} relative isolate shrink-0 overflow-hidden px-6 pt-7 pb-8 text-center text-white [@media(max-height:740px)]:pt-5 [@media(max-height:740px)]:pb-5`}
            >
              {STARS.map((t, i) => (
                <span key={i} aria-hidden className={s.star} style={{ left: t.left, top: t.top, fontSize: t.size, "--d": `${t.d}s` } as CSSProperties}>
                  ✦
                </span>
              ))}
              {BURSTS.map((b, i) => (
                <span key={i} aria-hidden className={s.burst} style={{ left: b.left, top: b.top }}>
                  {Array.from({ length: 12 }, (_, k) => (
                    <span key={k} className={s.spark} style={{ "--a": `${k * 30}deg`, "--r": `${b.r}px`, "--c": b.c, "--d": `${b.d}s` } as CSSProperties} />
                  ))}
                </span>
              ))}

              <Dialog.Close
                aria-label="Close"
                className="absolute top-3.5 right-3.5 z-10 grid size-10 place-items-center rounded-full bg-white/15 text-white ring-1 ring-white/25 transition hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                <XIcon className="size-5" />
              </Dialog.Close>

              <div
                className={`${s.badge} mx-auto grid size-16 place-items-center rounded-full bg-white shadow-lg ring-4 ring-white/25 [@media(max-height:740px)]:size-13`}
              >
                <BrandLogo eager className="size-11" />
              </div>
              <p className="mt-4 text-[11px] font-semibold tracking-[0.42em] text-white/85">HAPPY NEW YEAR</p>
              <p className={`${s.year} mt-1 text-7xl leading-none font-black tracking-tight tabular-nums sm:text-[5.5rem] [@media(max-height:740px)]:text-6xl`}>
                {year}
              </p>
              <p className="mt-3 text-[15px] font-medium text-white/95" lang="ta">
                இனிய புத்தாண்டு நல்வாழ்த்துகள்
              </p>
            </div>

            <div className="px-6 pt-6 pb-5 text-center sm:px-8 [@media(max-height:740px)]:pt-4 [@media(max-height:740px)]:pb-4">
              <Dialog.Title className="text-2xl font-semibold tracking-tight text-balance">
                {name ? `Happy New Year, ${name}!` : "Happy New Year!"}
              </Dialog.Title>
              <Dialog.Description
                render={<div />}
                className="mt-3 space-y-2.5 text-[15px] leading-relaxed [@media(max-height:740px)]:mt-2 [@media(max-height:740px)]:text-sm text-pretty text-muted-foreground"
              >
                {leader ? (
                  <>
                    <p>
                      Thank you for leading the KG Cinemas team through {year - 1}. Every full house, every happy guest and every smooth night started with you.
                    </p>
                    <p>Here&apos;s to {year}: packed shows, a team that keeps growing together, and plenty of reasons to celebrate.</p>
                  </>
                ) : (
                  <>
                    <p>
                      Thank you for every show you helped make special in {year - 1}: every smile at the counter, every careful count and every late night.{" "}
                      <span className="font-medium text-foreground">KG Cinemas shines because of you.</span>
                    </p>
                    <p>May {year} bring you and your family good health, happiness and many blockbuster moments.</p>
                  </>
                )}
              </Dialog.Description>

              <ul className="mt-5 flex justify-center gap-2 [@media(max-height:740px)]:mt-4" aria-label="Our wishes for you">
                {WISHES.map(({ icon: Icon, label }, i) => (
                  <li
                    key={label}
                    className={`${s.wish} inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 ring-1 ring-red-100`}
                    style={{ "--d": `${0.35 + i * 0.12}s` } as CSSProperties}
                  >
                    <Icon className="size-3.5" aria-hidden />
                    {label}
                  </li>
                ))}
              </ul>

              <Dialog.Close
                className={`${s.cta} mt-6 inline-flex h-12 w-full [@media(max-height:740px)]:mt-4 items-center justify-center rounded-2xl px-5 text-[15px] font-semibold text-white transition active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 focus-visible:outline-none`}
              >
                Thank you! Here&apos;s to {year}
              </Dialog.Close>
              <p className="mt-3 text-xs text-muted-foreground">With love and gratitude, the KG Cinemas family</p>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
