"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Dices } from "lucide-react";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenu, GuestMenuItem } from "@kg/qr/orders";
import { whenIdle } from "@/lib/later";
import type { Found } from "@/lib/menu";
import { budgetLine, canPickFrom, type Only, type Sort, shownMenu, topPicks } from "@/lib/menu-layout";
import { Banners } from "./menu/banners";
import { CategoryCircles } from "./menu/category-circles";
import { FilterChips } from "./menu/filter-chips";
import { MenuButton } from "./menu/menu-button";
import { MenuHeader } from "./menu/menu-header";
import { MenuSections } from "./menu/menu-sections";
import { QuickPicks } from "./menu/quick-picks";
import { goTo } from "./menu/scroll";
import { SearchBar } from "./menu/search-bar";
import type { Category, ChangeCart } from "./menu/types";
import { type Offer, type Place, UpsellOffer } from "./upsell-offer";
import { useBackClose } from "./use-back-close";

// Open only on a tap: fetched once the menu works (lib/later.ts).
const sheets = () => import("./menu/menu-dialogs");
const searchPage = () => import("./menu/search-page");
const SortSheet = dynamic(() => sheets().then((m) => m.SortSheet), { ssr: false });
const JumpSheet = dynamic(() => sheets().then((m) => m.JumpSheet), { ssr: false });
const PickDialog = dynamic(() => sheets().then((m) => m.PickDialog), { ssr: false });
const ItemDialog = dynamic(() => sheets().then((m) => m.ItemDialog), { ssr: false });
const SearchPage = dynamic(() => searchPage().then((m) => m.SearchPage), { ssr: false });

/**
 * The menu as the big food-delivery apps lay out their home and restaurant pages, top to bottom:
 * where the guest is (with Veg mode), a sticky search with "Pick for me" beside it, banners, a row of category
 * circles, filter chips, a rail of photo cards, then the whole menu by category with ADD on every photo.
 * A Menu button jumps between categories; the search covers the screen. Look and motion: styles/.
 * This file holds what the page remembers (filters, sort, folded categories, the open sheet) and where a
 * suggestion shows; each part is in ./menu/, and the calculations are in lib/menu-layout.ts.
 */
export function MenuHome({
  screen,
  line,
  orders,
  menu,
  cart,
  onChange,
  offer,
  onOffer,
  barLine = false,
}: {
  screen: string;
  line: string;
  /** The way to the guest's order history. */
  orders: ReactNode;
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
  // The search page is drawn only once it is opened: fetched ahead, so it opens at once.
  useEffect(() => whenIdle(() => void searchPage()), []);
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
  const shown = shownMenu(menu, { only, budget, under, sort });
  const picks = topPicks(shown);
  const canPick = canPickFrom(shown);
  const categoryOf = (i: GuestMenuItem) => menu.find((c) => c.items.some((x) => x.id === i.id))?.name ?? "";
  const clear = () => {
    setOnly("all");
    setBudget(false);
    setSort("menu");
  };
  /** Opens a category and scrolls to it. */
  const unfold = (c: Category) => {
    setClosed((list) => list.filter((x) => x !== c.id));
    goTo(c);
  };

  return (
    <div data-testid="guest-menu">
      <MenuHeader screen={screen} line={line} orders={orders} vegMode={mixed ? { on: only === "veg", onChange: (on) => setOnly(on ? "veg" : "all") } : null} />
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
        <CategoryCircles
          menu={menu}
          cart={cart}
          onPick={(c) => {
            if (!shown.some((x) => x.id === c.id)) clear();
            unfold(c);
          }}
        />
      )}

      <FilterChips sort={sort} onSort={() => setOpen("sort")} mixed={mixed} only={only} onOnly={setOnly} under={under} budget={budget} onBudget={setBudget} />

      {picks.length >= 3 && (
        <QuickPicks picks={picks} cart={cart} onChange={inRail} onOpen={setItem} below={offer?.place === "rail" && offerFor("rail", undefined, "none")} />
      )}

      <div className="mt-9 flex items-center gap-3 px-4" aria-hidden>
        <span className="h-px flex-1 bg-linear-to-r from-transparent via-(--kg-red)/60 to-primary/60" />
        <span className="caps text-(--highlight)!">Menu</span>
        <span className="h-px flex-1 bg-linear-to-l from-transparent via-(--kg-red)/60 to-primary/60" />
      </div>

      <MenuSections
        shown={shown}
        closed={closed}
        onFold={setClosed}
        onClear={clear}
        cart={cart}
        onChange={inList}
        onOpen={setItem}
        below={(itemId) => offerFor("list", itemId)}
      />

      <p className="mt-6 px-6 pb-4 text-center text-[13px] leading-relaxed text-muted-foreground">Pay by UPI or card. Your order is placed once it is paid.</p>

      {menu.length > 1 && <MenuButton raised={cart.length > 0} barLine={barLine} onOpen={() => setOpen("menu")} />}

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
            unfold(c);
          }}
          onClose={close}
        />
      )}

      <SortSheet open={open === "sort"} onClose={close} sort={sort} onSort={setSort} />

      <JumpSheet
        open={open === "menu"}
        onClose={close}
        menu={menu}
        cart={cart}
        onJump={(c) => {
          close();
          if (!shown.find((x) => x.id === c.id)) clear();
          unfold(c);
        }}
      />

      <PickDialog open={open === "pick"} onClose={close} menu={shown} cart={cart} onAdd={(next) => onChange(next, { kind: "more" })} />

      <ItemDialog
        item={item}
        onClose={() => setItem(null)}
        category={item ? categoryOf(item) : ""}
        cart={cart}
        onChange={inSheet}
        below={item && offer?.place === "sheet" && <div className="mt-3">{offerFor("sheet", item.id, "none")}</div>}
      />
    </div>
  );
}
