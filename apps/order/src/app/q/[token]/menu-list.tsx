"use client";

import { type ReactNode, useDeferredValue, useEffect, useRef, useState } from "react";
import { ArrowRight, Dices, LayoutGrid, Search, X } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent } from "@kg/ui/dialog";
import { Input } from "@kg/ui/input";
import { CategoryIcon, GoldLine } from "@/components/category-icon";
import { SHEET } from "@/components/sheet";
import { cravings, KINDS, kindOf, searchMenu } from "@/lib/menu";
import { glide } from "@/lib/motion";
import { type ChangeCart, Item, VegMark } from "./menu-item";
import { QuickPick } from "./quick-pick";
import { SEARCH, useMenuView } from "./use-menu-view";

type Only = "all" | "veg" | "nonveg";
type Category = GuestMenu[number];

/** Up to this many items are simply listed: quicker to read than to choose a category first. */
const SHORT = 8;

/**
 * The menu, so that nobody has to scroll through all of it. The start asks what the guest feels like: a tile
 * per category, that fit one phone screen together. A tile opens its category alone, with tabs to the others.
 * The search forgives slips and offers words to start with; "Pick for me" is for who can't decide.
 * Look and motion: guest-theme.css. Where later ideas go (numbers from the QR ideas verdicts):
 * - above the tiles: most ordered (3), audience-tag order (1), combo sets (6), "How many of you?" chips (4 + 7);
 * - inside a category: sold-out items last (13);
 * - under an item just added: one "Goes well with" suggestion (5).
 */
export function MenuList({ hero, menu, cart, onChange }: { hero: ReactNode; menu: GuestMenu; cart: CartLine[]; onChange: ChangeCart }) {
  const [text, setText] = useState("");
  const [only, setOnly] = useState<Only>("all");
  const [picking, setPicking] = useState(false);
  const { view, by, open, swap, start } = useMenuView();
  const query = useDeferredValue(text).trim();
  const input = useRef<HTMLInputElement>(null);

  const all = menu.flatMap((c) => c.items);
  const shown = menu.map((c) => ({ ...c, items: c.items.filter((i) => only === "all" || i.isVeg === (only === "veg")) })).filter((c) => c.items.length > 0);
  const filter = <VegFilter only={only} onChange={setOnly} />;
  const inOrder = (c: Category) => cart.reduce((n, l) => (c.items.some((i) => i.id === l.itemId) ? n + l.quantity : n), 0);

  if (all.length <= SHORT || menu.length < 2)
    return (
      <>
        {hero}
        {menu.map((c) => (
          <section key={c.id} className="pt-6 pb-4">
            <h2 className="font-headline text-[2rem] md:text-4xl">{c.name}</h2>
            <Items category={c} cart={cart} onChange={onChange} />
          </section>
        ))}
      </>
    );

  const category = shown.find((c) => c.id === view);
  if (category)
    return (
      <CategoryPage
        category={category}
        categories={shown}
        by={by}
        filter={isMixed(menu.find((c) => c.id === view)!) && filter}
        cart={cart}
        onChange={onChange}
        onSwap={swap}
        onStart={start}
        onSearch={() => {
          setText("");
          open(SEARCH);
          input.current?.focus();
        }}
      />
    );

  const searching = view === SEARCH;
  const found = searching ? searchMenu(shown, query) : [];
  /** Comes up when the page opens, not each time the guest is back here. */
  const rise = by === "load" && "rise";
  const canPick = KINDS.filter((k) => shown.some((c) => kindOf(c.name) === k && c.items.some((i) => i.isAvailable))).length > 1;
  return (
    <div>
      <GoldLine />
      {!searching && hero}
      <form
        role="search"
        className={cn(
          "z-30 mx-[calc(50%-50vw)] px-[calc(50vw-50%)]",
          searching ? "sticky top-0 -mt-4 border-b border-white/8 bg-background/85 py-2 backdrop-blur-xl" : [rise, "[--i:2]"],
        )}
        onSubmit={(e) => {
          e.preventDefault();
          // Puts the keyboard away, so the results have the whole screen.
          input.current?.blur();
        }}
      >
        <div className="mx-auto flex max-w-xl gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-foreground/70" aria-hidden />
            <Input
              ref={input}
              value={searching ? text : ""}
              onFocus={() => {
                if (searching) return;
                setText("");
                open(SEARCH);
              }}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search"
              aria-label="Search the menu"
              autoComplete="off"
              autoCorrect="off"
              enterKeyHint="search"
              className={cn(
                "h-12 rounded-full border-white/10 bg-white/8 pl-11 text-base backdrop-blur-md placeholder:text-foreground/65 md:text-base dark:bg-white/8",
                searching ? "pr-12" : "pr-3",
              )}
              data-testid="guest-search"
            />
            {searching && (
              <button
                type="button"
                aria-label="Close the search"
                className="absolute top-0.5 right-0.5 flex size-11 items-center justify-center rounded-full text-foreground/80"
                onClick={start}
                data-testid="guest-search-close"
              >
                <X className="size-5" />
              </button>
            )}
          </div>
          {all.some((i) => i.isVeg) && all.some((i) => !i.isVeg) && filter}
        </div>
      </form>

      {searching && query ? (
        <div className="pt-3" data-testid="guest-results">
          <p role="status" className="sr-only">
            {found.length} found
          </p>
          {found.length > 0 ? (
            <ul className="md:grid md:grid-cols-2 md:gap-x-14">
              {found.map(({ item, category: name }) => (
                <Item key={item.id} item={item} category={name} cart={cart} onChange={onChange} />
              ))}
            </ul>
          ) : (
            <p className="pt-10 pb-6 text-center text-muted-foreground" data-testid="guest-nothing-found">
              Nothing called “{query}”.
              {only !== "all" && (
                <button type="button" className="mx-auto mt-1 block h-11 font-semibold text-(--highlight)" onClick={() => setOnly("all")}>
                  Look in the whole menu
                </button>
              )}
            </p>
          )}
        </div>
      ) : null}

      {searching && (!query || found.length === 0) && (
        <Words
          words={cravings(shown)}
          onPick={(word) => {
            setText(word);
            input.current?.blur();
          }}
        />
      )}
      {(!searching || !query) && (
        <ul className="guest-tiles mt-4 grid grid-cols-3 gap-2 min-[560px]:grid-cols-4 md:mt-8 md:gap-4" data-testid="guest-tiles">
          {shown.map((c, n) => (
            <li key={c.id} className={cn(rise)} style={{ "--i": 2.5 + n * 0.35 } as React.CSSProperties}>
              <Tile
                name={c.name}
                label={`${c.name}, ${c.items.length} ${c.items.length === 1 ? "item" : "items"}`}
                count={inOrder(c)}
                icon={<CategoryIcon name={c.name} className="size-9 md:size-11" />}
                onClick={(e) => {
                  // The icon that was tapped becomes the one beside the category's name.
                  e.currentTarget.querySelector<HTMLElement>("[data-icon]")!.style.viewTransitionName = "category-icon";
                  open(c.id);
                }}
              />
            </li>
          ))}
          {canPick && (
            <li className={cn(rise)} style={{ "--i": 2.5 + shown.length * 0.35 } as React.CSSProperties}>
              <Tile
                name="Pick for me"
                label="Can't decide? Pick for me"
                special
                icon={<Dices className="size-9 md:size-11" strokeWidth={1.4} />}
                onClick={() => setPicking(true)}
              />
            </li>
          )}
        </ul>
      )}

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent className={SHEET} showCloseButton={false}>
          {picking && <QuickPick menu={shown} cart={cart} onAdd={(next) => onChange(next, { kind: "more" })} onClose={() => setPicking(false)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const isMixed = (c: Category) => c.items.some((i) => i.isVeg) && c.items.some((i) => !i.isVeg);

function Items({ category, cart, onChange }: { category: Category; cart: CartLine[]; onChange: ChangeCart }) {
  return (
    <ul className="mt-2 md:grid md:grid-cols-2 md:gap-x-14">
      {category.items.map((i) => (
        <Item key={i.id} item={i} cart={cart} onChange={onChange} />
      ))}
    </ul>
  );
}

function Tile({
  name,
  label,
  icon,
  count = 0,
  special,
  onClick,
}: {
  name: string;
  label: string;
  icon: ReactNode;
  /** How many of it are in the order. */
  count?: number;
  special?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      aria-label={count > 0 ? `${label}, ${count} in your order` : label}
      className={cn(
        "tile press relative flex h-full min-h-24 w-full flex-col justify-between gap-2 rounded-3xl p-3 text-left md:min-h-36 md:p-5",
        special && "tile-special",
      )}
      onClick={onClick}
      data-testid={`guest-tile-${name}`}
    >
      {special && <span className="tile-light" aria-hidden />}
      <span className="w-fit" data-icon>
        {icon}
      </span>
      <span className="font-display text-[13px] leading-[1.2] font-semibold min-[360px]:text-sm md:text-lg">{name}</span>
      {count > 0 && (
        <span className="pop gold absolute top-2.5 right-2.5 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[13px] font-semibold text-primary-foreground tabular-nums">
          {count}
        </span>
      )}
    </button>
  );
}

/** Words that find something, for who would rather tap than type. */
function Words({ words, onPick }: { words: string[]; onPick: (word: string) => void }) {
  if (words.length === 0) return null;
  return (
    <ul className="mx-auto flex max-w-xl flex-wrap gap-2 pt-4" aria-label="Search for">
      {words.map((word) => (
        <li key={word}>
          <button
            type="button"
            className="press font-display h-11 rounded-full border border-white/10 bg-white/6 px-4 text-[15px] font-semibold"
            onClick={() => onPick(word)}
            data-testid={`guest-word-${word}`}
          >
            {word}
          </button>
        </li>
      ))}
    </ul>
  );
}

function VegFilter({ only, onChange }: { only: Only; onChange: (only: Only) => void }) {
  return (
    <div className="flex shrink-0 gap-2">
      {(["veg", "nonveg"] as const).map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={only === key}
          aria-label={key === "veg" ? "Only veg" : "Only non-veg"}
          onClick={() => onChange(only === key ? "all" : key)}
          className={cn(
            "flex size-12 items-center justify-center gap-2 rounded-full border border-white/10 bg-white/8 text-sm font-medium transition-colors duration-200 md:w-auto md:px-4",
            only === key && "border-(--ring) bg-primary/45",
          )}
          data-testid={`guest-filter-${key}`}
        >
          <VegMark veg={key === "veg"} /> <span className="max-md:hidden">{key === "veg" ? "Veg" : "Non-veg"}</span>
        </button>
      ))}
    </div>
  );
}

/** One category alone, with a tab to each other one, and the next one at its end. */
function CategoryPage({
  category: c,
  categories,
  by,
  filter,
  cart,
  onChange,
  onSwap,
  onStart,
  onSearch,
}: {
  category: Category;
  categories: GuestMenu;
  by: string;
  filter: ReactNode;
  cart: CartLine[];
  onChange: ChangeCart;
  onSwap: (id: string) => void;
  onStart: () => void;
  onSearch: () => void;
}) {
  const tabs = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const next = categories[categories.findIndex((x) => x.id === c.id) + 1];
  const from = Math.min(...c.items.map((i) => i.pricePaise));
  useEffect(() => {
    const row = tabs.current;
    const tab = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && tab) row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: glide() });
    // Screen readers go on from here.
    title.current?.focus({ preventScroll: true });
  }, [c.id]);
  return (
    <div data-testid="guest-category-page">
      <GoldLine />
      <div className="sticky top-0 z-30 mx-[calc(50%-50vw)] -mt-4 border-b border-white/8 bg-background/85 px-[calc(50vw-50%)] backdrop-blur-xl">
        <div className="-mr-5 flex items-center gap-1 py-2 md:mr-0">
          <Button
            variant="ghost"
            className="-ml-2 size-11 shrink-0 rounded-full"
            aria-label="All categories"
            onClick={onStart}
            data-testid="guest-all-categories"
          >
            <LayoutGrid className="size-5 text-(--highlight)" />
          </Button>
          <Button variant="ghost" className="size-11 shrink-0 rounded-full" aria-label="Search the menu" onClick={onSearch} data-testid="guest-open-search">
            <Search className="size-5 text-foreground/80" />
          </Button>
          <div ref={tabs} className="no-scrollbar relative flex min-w-0 flex-1 gap-1 overflow-x-auto pr-5">
            {categories.map((x) => (
              <button
                key={x.id}
                type="button"
                aria-current={x.id === c.id ? "true" : undefined}
                className={cn(
                  "font-display h-11 shrink-0 rounded-full px-4 text-[15px] font-semibold transition-colors duration-300",
                  x.id === c.id ? "bg-white/12 text-foreground" : "text-muted-foreground",
                )}
                onClick={() => x.id !== c.id && onSwap(x.id)}
                data-testid={`guest-category-${x.name}`}
              >
                {x.name}
              </button>
            ))}
          </div>
        </div>
      </div>
      <section key={c.id} className={cn("pt-6", by === "tab" && "step")}>
        <div className="flex items-center gap-4">
          <span className="tile flex size-15 shrink-0 items-center justify-center rounded-3xl max-[359px]:hidden">
            <span style={{ viewTransitionName: "category-icon" }}>
              <CategoryIcon name={c.name} className="size-8" />
            </span>
          </span>
          <div className="min-w-0 flex-1">
            <h2 ref={title} tabIndex={-1} className="font-headline text-[1.625rem] outline-none min-[360px]:text-[1.75rem] md:text-4xl">
              {c.name}
            </h2>
            <p className="mt-1 text-[15px] text-muted-foreground tabular-nums">
              {c.items.length} {c.items.length === 1 ? "item" : "items"} · from {formatRupeesShort(from)}
            </p>
          </div>
          {filter}
        </div>
        <Items category={c} cart={cart} onChange={onChange} />
        <button
          type="button"
          className="tile press mt-4 flex min-h-19 w-full items-center gap-4 rounded-3xl px-5 text-left"
          onClick={() => (next ? onSwap(next.id) : onStart())}
          data-testid="guest-next-category"
        >
          {next ? (
            <CategoryIcon name={next.name} className="size-7 shrink-0" />
          ) : (
            <LayoutGrid className="size-6 shrink-0 text-(--highlight)" strokeWidth={1.4} />
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] leading-5 text-muted-foreground">{next ? "Next" : "That was the last one"}</span>
            <span className="font-display block text-[17px] leading-6 font-semibold">{next?.name ?? "All categories"}</span>
          </span>
          <ArrowRight className="size-5 shrink-0 text-(--highlight)" aria-hidden />
        </button>
      </section>
    </div>
  );
}
