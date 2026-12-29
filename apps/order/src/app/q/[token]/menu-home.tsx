"use client";

import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { Armchair, ArrowLeft, ArrowUpDown, BookOpen, ChevronDown, ChevronRight, Dices, Search, X } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenu, GuestMenuItem } from "@kg/qr/orders";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@kg/ui/dialog";
import badge from "@/app/icon.png";
import { CategoryArt, CategoryIcon, GoldLine } from "@/components/category-icon";
import { SHEET } from "@/components/sheet";
import { cravings, type Found, KINDS, kindOf, searchMenu } from "@/lib/menu";
import { glide } from "@/lib/motion";
import { type ChangeCart, countOf, ItemRow, ItemSheet, PickCard, photoUrl, VegMark } from "./menu-item";
import { QuickPick } from "./quick-pick";
import { type Offer, type Place, UpsellOffer } from "./upsell-offer";
import { useBackClose } from "./use-back-close";

type Only = "all" | "veg" | "nonveg";
type Sort = "menu" | "low" | "high";
type Category = GuestMenu[number];

const SORTS: { key: Sort; label: string }[] = [
  { key: "menu", label: "Recommended" },
  { key: "low", label: "Price: low to high" },
  { key: "high", label: "Price: high to low" },
];

/** A round price that some items are under, but not all: the "Under ₹…" chip. Null when no such price helps. */
export function budgetLine(items: GuestMenuItem[]): number | null {
  const prices = items.filter((i) => i.isAvailable).map((i) => i.pricePaise);
  if (prices.length < 6) return null;
  for (const rupees of [100, 150, 200, 250, 300, 400, 500]) {
    const under = prices.filter((p) => p <= rupees * 100).length;
    if (under >= prices.length / 4 && under < prices.length) return rupees * 100;
  }
  return null;
}

/**
 * The rail of quick picks: the first item that can be ordered from each category (one with a photo first, when
 * a category has one), then more of them when there are few categories. The office's own order says what is first.
 */
export function topPicks(menu: GuestMenu, most = 8): { item: GuestMenuItem; category: string }[] {
  const lists = menu.map((c) =>
    c.items
      .filter((i) => i.isAvailable)
      .sort((a, b) => Number(!a.photoId) - Number(!b.photoId))
      .map((item) => ({ item, category: c.name })),
  );
  const picks = lists.flatMap((list) => list.slice(0, 1));
  for (const list of lists) for (const p of list.slice(1)) if (picks.length < most) picks.push(p);
  return picks.slice(0, most);
}

const photoOf = (c: Category) => c.items.find((i) => i.photoId && i.isAvailable)?.photoId ?? c.items.find((i) => i.photoId)?.photoId ?? null;
const fromPrice = (c: Category) => Math.min(...c.items.map((i) => i.pricePaise));
const sectionId = (c: { id: string }) => `menu-${c.id}`;

/** Scrolls to a category's section, under the sticky search bar. */
function goTo(c: { id: string }) {
  // After a sheet or the search has closed, and the page is back.
  setTimeout(() => document.getElementById(sectionId(c))?.scrollIntoView({ behavior: glide(), block: "start" }), 60);
}

/**
 * The menu as the big food-delivery apps lay out their home and restaurant pages, top to bottom:
 * where the guest is (with Veg mode), a sticky search with "Pick for me" beside it, banners, a row of category
 * circles, filter chips, a rail of photo cards, then the whole menu by category with ADD on every photo.
 * A Menu button jumps between categories; the search covers the screen. Look and motion: guest-theme.css.
 */
export function MenuHome({
  screen,
  line,
  menu,
  cart,
  onChange,
  offer,
  onOffer,
  barLine = false,
}: {
  screen: string;
  line: string;
  menu: GuestMenu;
  cart: CartLine[];
  onChange: ChangeCart;
  /** The premium suggestion on show, for an item just added; it shows where that item was added. */
  offer?: Offer | null;
  onOffer?: { take: () => void; close: () => void; gone: () => void };
  /** A line shows over the cart bar (the spend target): the Menu button sits above it. */
  barLine?: boolean;
}) {
  const [only, setOnly] = useState<Only>("all");
  const [sort, setSort] = useState<Sort>("menu");
  const [budget, setBudget] = useState(false);
  const [closed, setClosed] = useState<string[]>([]);
  const [open, setOpen] = useState<null | "search" | "sort" | "menu" | "pick">(null);
  const [item, setItem] = useState<GuestMenuItem | null>(null);
  const close = () => setOpen(null);
  useBackClose(open !== null, close);
  useBackClose(item !== null, () => setItem(null));

  const all = useMemo(() => menu.flatMap((c) => c.items), [menu]);
  const found = useMemo(() => new Map<string, Found>(menu.flatMap((c) => c.items.map((item) => [item.id, { item, category: c.name }] as const))), [menu]);
  /** Each place on the page reports itself with what it adds. */
  const at =
    (place: Place): ChangeCart =>
    (next, feel) =>
      onChange(next, feel, place);
  const [inList, inSearch, inRail, inSheet] = (["list", "search", "rail", "sheet"] as const).map(at);
  // A suggestion made in the item's sheet or the search goes with it when that closes.
  const gone = onOffer?.gone;
  const offerPlace = offer?.place;
  useEffect(() => {
    if ((offerPlace === "sheet" && item === null) || (offerPlace === "search" && open !== "search")) gone?.();
  }, [offerPlace, item, open, gone]);
  /** The suggestion, when it belongs here: added at this place, from this item. */
  const offerFor = (place: Place, itemId?: string, pointAt?: "right" | "left" | "none") =>
    offer && onOffer && offer.place === place && (itemId === undefined || offer.fromKey.split("|")[0] === itemId) ? (
      <UpsellOffer
        key={offer.rule.id + offer.fromKey}
        offer={offer}
        items={found}
        onTake={onOffer.take}
        onClose={onOffer.close}
        onGone={onOffer.gone}
        pointAt={pointAt}
      />
    ) : undefined;
  const mixed = all.some((i) => i.isVeg) && all.some((i) => !i.isVeg);
  const under = useMemo(() => budgetLine(all), [all]);
  const shown = menu
    .map((c) => {
      const items = c.items.filter((i) => (only === "all" || i.isVeg === (only === "veg")) && (!budget || !under || i.pricePaise <= under));
      // Sold-out items go last; the office's order otherwise, or by price when asked.
      const ordered = [...items].sort(
        (a, b) =>
          Number(!a.isAvailable) - Number(!b.isAvailable) || (sort === "menu" ? 0 : sort === "low" ? a.pricePaise - b.pricePaise : b.pricePaise - a.pricePaise),
      );
      return { ...c, items: ordered };
    })
    .filter((c) => c.items.length > 0);
  const picks = topPicks(shown);
  const canPick = KINDS.filter((k) => shown.some((c) => kindOf(c.name) === k && c.items.some((i) => i.isAvailable))).length > 1;
  const categoryOf = (i: GuestMenuItem) => menu.find((c) => c.items.some((x) => x.id === i.id))?.name ?? "";
  const clear = () => {
    setOnly("all");
    setBudget(false);
    setSort("menu");
  };

  return (
    <div data-testid="guest-menu">
      <GoldLine />
      <header className="guest-light flex items-center gap-3 px-4 pt-4 pb-1.5">
        <Image
          src={badge}
          alt="KG Cinemas"
          width={44}
          height={44}
          unoptimized
          priority
          className="size-11 shrink-0 rounded-full ring-1 ring-(--kg-red)/70 ring-offset-2 ring-offset-background"
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5">
            <Armchair className="size-[18px] shrink-0 text-(--highlight)" aria-hidden />
            <span className="font-headline truncate text-lg">{screen}</span>
          </p>
          <p className="truncate text-[13px] text-muted-foreground">KG Cinemas · {line}</p>
        </div>
        {mixed && <VegMode on={only === "veg"} onChange={(on) => setOnly(on ? "veg" : "all")} />}
      </header>
      <div className="seam mx-4" aria-hidden />
      <div className="sticky top-0 z-30 bg-background/88 px-4 py-2.5 backdrop-blur-xl">
        <div className="flex gap-2.5">
          <SearchBar menu={menu} onOpen={() => setOpen("search")} />
          {canPick && (
            <button
              type="button"
              className="raised press flex size-12 shrink-0 flex-col items-center justify-center rounded-2xl text-(--highlight)"
              aria-label="Can't decide? Pick for me"
              onClick={() => setOpen("pick")}
              data-testid="guest-pick-for-me"
            >
              <Dices className="size-5" />
              <span className="text-[9px] leading-tight font-extrabold tracking-wider uppercase">Pick</span>
            </button>
          )}
        </div>
      </div>

      {/* Always there, from what the filters leave: a filter changes which banners show, never the page's layout. */}
      <Banners key={`${only}-${budget}`} menu={shown} />

      {menu.length > 1 && (
        <section className="pt-6" aria-labelledby="guest-craving">
          <h2 id="guest-craving" className="font-headline px-4 text-xl">
            What are you craving?
          </h2>
          <ul className="rail mt-3 gap-1 px-2.5 pb-1" data-testid="guest-categories">
            {menu.map((c) => {
              const n = c.items.reduce((sum, i) => sum + countOf(cart, i.id), 0);
              const photo = photoOf(c);
              return (
                <li key={c.id} className="shrink-0">
                  <button
                    type="button"
                    className="press flex w-[5.5rem] flex-col items-center gap-2 py-1"
                    onClick={() => {
                      if (!shown.some((x) => x.id === c.id)) clear();
                      setClosed((list) => list.filter((x) => x !== c.id));
                      goTo(c);
                    }}
                    aria-label={n > 0 ? `${c.name}, ${n} in your order` : c.name}
                    data-testid={`guest-circle-${c.name}`}
                  >
                    <span className="relative">
                      {photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={photoUrl(photo)} alt="" className="dim size-[4.5rem] rounded-full bg-muted object-cover ring-1 ring-white/10" />
                      ) : (
                        <CategoryArt name={c.name} className="size-[4.5rem] rounded-full ring-1 ring-white/10" icon="size-8" />
                      )}
                      {n > 0 && (
                        <span className="pop gold absolute -top-0.5 -right-0.5 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[13px] font-extrabold tabular-nums ring-2 ring-background">
                          {n}
                        </span>
                      )}
                    </span>
                    <span className="w-full truncate text-center text-[13px] leading-tight font-semibold text-foreground/90">{c.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filters">
        <Chip on={sort !== "menu"} onClick={() => setOpen("sort")} testId="guest-sort">
          <ArrowUpDown className="size-4" /> {sort === "menu" ? "Sort" : SORTS.find((s) => s.key === sort)!.label}
          <ChevronDown className="size-4" />
        </Chip>
        {mixed && (
          <>
            <Chip on={only === "veg"} onClick={() => setOnly(only === "veg" ? "all" : "veg")} testId="guest-filter-veg">
              <VegMark veg /> Veg
            </Chip>
            <Chip on={only === "nonveg"} onClick={() => setOnly(only === "nonveg" ? "all" : "nonveg")} testId="guest-filter-nonveg">
              <VegMark veg={false} /> Non-veg
            </Chip>
          </>
        )}
        {under && (
          <Chip on={budget} onClick={() => setBudget(!budget)} testId="guest-filter-budget">
            Under {formatRupeesShort(under)}
          </Chip>
        )}
      </div>

      {picks.length >= 3 && (
        <section className="pt-7" aria-labelledby="guest-picks">
          <h2 id="guest-picks" className="caps px-4">
            Quick picks
          </h2>
          <ul className="rail mt-4 gap-3.5 px-4 pb-1">
            {picks.map((p) => (
              <PickCard key={p.item.id} item={p.item} category={p.category} cart={cart} onChange={inRail} onOpen={setItem} />
            ))}
          </ul>
          {offer?.place === "rail" && <div className="px-4">{offerFor("rail", undefined, "none")}</div>}
        </section>
      )}

      <div className="mt-9 flex items-center gap-3 px-4" aria-hidden>
        <span className="h-px flex-1 bg-linear-to-r from-transparent via-(--kg-red)/60 to-primary/60" />
        <span className="caps text-(--highlight)!">Menu</span>
        <span className="h-px flex-1 bg-linear-to-l from-transparent via-(--kg-red)/60 to-primary/60" />
      </div>

      {shown.length === 0 ? (
        <div className="px-6 pt-12 pb-6 text-center" data-testid="guest-nothing-found">
          <p className="text-muted-foreground">Nothing on the menu matches these filters.</p>
          <button type="button" className="mt-2 h-11 font-bold text-(--highlight)" onClick={clear}>
            Clear filters
          </button>
        </div>
      ) : (
        shown.map((c, n) => {
          const folded = closed.includes(c.id);
          return (
            <section key={c.id} id={sectionId(c)} className="scroll-mt-[4.25rem]" data-testid={`guest-section-${c.name}`}>
              {n > 0 && <div className="h-2.5 bg-white/[0.035]" aria-hidden />}
              <h2>
                <button
                  type="button"
                  aria-expanded={!folded}
                  className="flex min-h-16 w-full items-center gap-3 px-4 pt-3 text-left"
                  onClick={() => setClosed(folded ? closed.filter((x) => x !== c.id) : [...closed, c.id])}
                  data-testid={`guest-category-${c.name}`}
                >
                  <span className="font-headline min-w-0 flex-1 text-[1.1875rem]">
                    {c.name} <span className="font-semibold text-muted-foreground tabular-nums">({c.items.length})</span>
                  </span>
                  <ChevronDown className={cn("size-5 shrink-0 transition-transform duration-300", folded && "-rotate-90")} aria-hidden />
                </button>
              </h2>
              {!folded && (
                <ul className="px-4">
                  {c.items.map((i) => (
                    <ItemRow key={i.id} item={i} cart={cart} onChange={inList} onOpen={setItem} below={offerFor("list", i.id)} />
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}

      <p className="mt-6 px-6 pb-4 text-center text-[13px] leading-relaxed text-muted-foreground">Pay by UPI or card. Your order is placed once it is paid.</p>

      {menu.length > 1 && (
        <button
          type="button"
          className={cn(
            "press fixed right-4 z-30 flex h-12 items-center gap-2 rounded-2xl bg-[#2b2722] px-4 font-display text-[15px] font-extrabold tracking-wide shadow-xl shadow-black/60 ring-1 ring-white/10 transition-[bottom] duration-300 min-[600px]:right-[calc(50vw-17rem)]",
            cart.length === 0
              ? "bottom-[calc(1.25rem+env(safe-area-inset-bottom))]"
              : barLine
                ? "bottom-[calc(8.5rem+env(safe-area-inset-bottom))]"
                : "bottom-[calc(5.75rem+env(safe-area-inset-bottom))]",
          )}
          onClick={() => setOpen("menu")}
          data-testid="guest-menu-button"
        >
          <BookOpen className="size-[18px] text-(--highlight)" /> MENU
        </button>
      )}

      {open === "search" && (
        <SearchPage
          menu={menu}
          cart={cart}
          onChange={inSearch}
          offerFor={(itemId) => offerFor("search", itemId)}
          onOpen={setItem}
          onCategory={(c) => {
            close();
            clear();
            setClosed((list) => list.filter((x) => x !== c.id));
            goTo(c);
          }}
          onClose={close}
        />
      )}

      <Dialog open={open === "sort"} onOpenChange={(o) => !o && close()}>
        <DialogContent className={SHEET} showCloseButton={false}>
          <SheetTitle title="Sort by" onClose={close} />
          <ul className="px-3 pb-[max(1rem,env(safe-area-inset-bottom))]" role="radiogroup">
            {SORTS.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={sort === s.key}
                  className="flex min-h-14 w-full items-center gap-3 rounded-xl px-3 text-left text-base font-semibold"
                  onClick={() => {
                    setSort(s.key);
                    close();
                  }}
                  data-testid={`guest-sort-${s.key}`}
                >
                  <span className="flex-1">{s.label}</span>
                  <span className={cn("flex size-6 items-center justify-center rounded-full border-2", sort === s.key ? "border-primary" : "border-white/25")}>
                    {sort === s.key && <span className="size-3 rounded-full bg-primary" />}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "menu"} onOpenChange={(o) => !o && close()}>
        <DialogContent className={SHEET} showCloseButton={false}>
          <SheetTitle title="Menu" onClose={close} />
          <ul className="min-h-0 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="guest-menu-sheet">
            {menu.map((c) => {
              const here = shown.find((x) => x.id === c.id);
              const n = c.items.reduce((sum, i) => sum + countOf(cart, i.id), 0);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className="flex min-h-13 w-full items-center gap-3 rounded-xl px-3 text-left"
                    onClick={() => {
                      close();
                      if (!here) clear();
                      setClosed((list) => list.filter((x) => x !== c.id));
                      goTo(c);
                    }}
                    data-testid={`guest-jump-${c.name}`}
                  >
                    <CategoryIcon name={c.name} className="size-5 shrink-0" />
                    <span className="font-display min-w-0 flex-1 truncate text-base font-bold">{c.name}</span>
                    {n > 0 && <span className="rounded-full bg-primary/20 px-2 py-0.5 text-xs font-bold text-(--highlight) tabular-nums">{n} added</span>}
                    <span className="w-6 text-right text-sm text-muted-foreground tabular-nums">{c.items.length}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "pick"} onOpenChange={(o) => !o && close()}>
        <DialogContent className={SHEET} showCloseButton={false}>
          {open === "pick" && <QuickPick menu={shown} cart={cart} onAdd={(next) => onChange(next, { kind: "more" })} onClose={close} />}
        </DialogContent>
      </Dialog>

      <Dialog open={item !== null} onOpenChange={(o) => !o && setItem(null)}>
        <DialogContent className={cn(SHEET, "max-h-[90dvh]")} showCloseButton={false}>
          {item && (
            <ItemSheet
              item={item}
              category={categoryOf(item)}
              cart={cart}
              onChange={inSheet}
              onClose={() => setItem(null)}
              below={offer?.place === "sheet" && <div className="mt-3">{offerFor("sheet", item.id, "none")}</div>}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Veg mode, as the apps put it by the search: only veg items while it is on. */
function VegMode({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Veg mode: show only veg items"
      onClick={() => onChange(!on)}
      className="flex shrink-0 flex-col items-center gap-1"
      data-testid="guest-veg-mode"
    >
      <span className={cn("text-[10px] leading-[1.1] font-extrabold tracking-wide", on ? "text-green-400" : "text-foreground/80")}>
        VEG
        <br />
        MODE
      </span>
      <span className={cn("relative h-5 w-9 rounded-full transition-colors duration-300", on ? "bg-green-600" : "bg-white/18")}>
        <span className={cn("absolute top-0.5 left-0.5 size-4 rounded-full bg-foreground transition-transform duration-300", on && "translate-x-4")} />
      </span>
    </button>
  );
}

function SheetTitle({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center gap-3 px-5 pt-5 pb-2">
      <DialogTitle className="font-headline min-w-0 flex-1 text-xl">{title}</DialogTitle>
      <DialogDescription className="sr-only">{title}</DialogDescription>
      <button type="button" className="-mr-2 flex size-10 items-center justify-center rounded-full bg-white/7" aria-label="Close" onClick={onClose}>
        <X className="size-5" />
      </button>
    </div>
  );
}

function Chip({ on, onClick, testId, children }: { on: boolean; onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "press flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[15px] font-semibold whitespace-nowrap",
        on ? "bg-primary/18 text-(--highlight) ring-1 ring-primary/70" : "raised text-foreground/90",
      )}
      data-testid={testId}
    >
      {children}
      {on && testId !== "guest-sort" && <X className="size-4" aria-hidden />}
    </button>
  );
}

/** Words for the search's hint, one after another: what the menu has. */
function hintWords(menu: GuestMenu): string[] {
  const words = [...cravings(menu, 6), ...menu.map((c) => c.name)];
  return [...new Set(words)].slice(0, 8);
}

/** The search bar on the page: a button that opens the search, with a hint that changes word by word, a few times. */
function SearchBar({ menu, onOpen }: { menu: GuestMenu; onOpen: () => void }) {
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

/**
 * Banners at the top, one per category that has a photo, swiped sideways with dots under them. They change by
 * themselves a few times when the page opens and then rest; a touch stops them.
 */
function Banners({ menu }: { menu: GuestMenu }) {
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

/** The search, over the whole screen: words to tap while nothing is typed, then what matches as the guest types. */
function SearchPage({
  menu,
  cart,
  onChange,
  offerFor,
  onOpen,
  onCategory,
  onClose,
}: {
  menu: GuestMenu;
  cart: CartLine[];
  onChange: ChangeCart;
  offerFor: (itemId: string) => ReactNode;
  onOpen: (item: GuestMenuItem) => void;
  onCategory: (c: Category) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const query = useDeferredValue(text).trim();
  const input = useRef<HTMLInputElement>(null);
  const found = query ? searchMenu(menu, query) : [];
  const words = cravings(menu);
  useEffect(() => {
    input.current?.focus();
    // The page under it stays where it was.
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);
  return (
    <div
      className="step fixed inset-0 z-40 flex flex-col bg-background"
      role="dialog"
      aria-modal="true"
      aria-label="Search the menu"
      data-testid="guest-search-page"
    >
      <form
        role="search"
        className="mx-auto flex w-full max-w-xl shrink-0 items-center gap-1 border-b border-white/8 px-2 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          // Puts the keyboard away, so the results have the whole screen.
          input.current?.blur();
        }}
      >
        <button
          type="button"
          className="flex size-11 shrink-0 items-center justify-center rounded-full"
          aria-label="Back to the menu"
          onClick={onClose}
          data-testid="guest-search-close"
        >
          <ArrowLeft className="size-5" />
        </button>
        <div className="relative min-w-0 flex-1">
          <input
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search for popcorn, drinks…"
            aria-label="Search the menu"
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="search"
            className="raised h-12 w-full rounded-2xl pr-11 pl-4 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-(--ring)"
            data-testid="guest-search-input"
          />
          {text && (
            <button
              type="button"
              aria-label="Clear"
              className="absolute top-0.5 right-0.5 flex size-11 items-center justify-center rounded-full text-muted-foreground"
              onClick={() => {
                setText("");
                input.current?.focus();
              }}
            >
              <X className="size-5" />
            </button>
          )}
        </div>
      </form>
      <div className="mx-auto min-h-0 w-full max-w-xl flex-1 overflow-y-auto overscroll-contain pb-28">
        {query ? (
          found.length > 0 ? (
            <>
              <p role="status" className="px-4 pt-4 text-[13px] font-semibold text-muted-foreground">
                {found.length} {found.length === 1 ? "match" : "matches"}
              </p>
              <ul className="px-4" data-testid="guest-results">
                {found.map(({ item, category }) => (
                  <ItemRow key={item.id} item={item} category={category} cart={cart} onChange={onChange} onOpen={onOpen} below={offerFor(item.id)} />
                ))}
              </ul>
            </>
          ) : (
            <p role="status" className="px-6 pt-14 text-center text-muted-foreground" data-testid="guest-no-results">
              Nothing called &ldquo;{query}&rdquo;. Try another word.
            </p>
          )
        ) : null}
        {(!query || found.length === 0) && (
          <>
            {words.length > 0 && (
              <section className="px-4 pt-5">
                <h2 className="caps">Popular searches</h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {words.map((word) => (
                    <li key={word}>
                      <button
                        type="button"
                        className="raised press flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-[15px] font-semibold"
                        onClick={() => {
                          setText(word);
                          input.current?.blur();
                        }}
                        data-testid={`guest-word-${word}`}
                      >
                        <Search className="size-4 text-muted-foreground" aria-hidden /> {word}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="px-4 pt-7">
              <h2 className="caps">Categories</h2>
              <ul className="mt-2">
                {menu.map((c) => (
                  <li key={c.id}>
                    <button type="button" className="flex min-h-14 w-full items-center gap-3.5 text-left" onClick={() => onCategory(c)}>
                      <span className="banner-plain flex size-10 shrink-0 items-center justify-center rounded-xl">
                        <CategoryIcon name={c.name} className="size-5" />
                      </span>
                      <span className="font-display min-w-0 flex-1 truncate font-bold">{c.name}</span>
                      <span className="text-sm text-muted-foreground tabular-nums">{c.items.length}</span>
                      <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
