"use client";

import { type ReactNode, useDeferredValue, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Search, X } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { cravings, searchMenu } from "@/lib/menu";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenu, GuestMenuItem } from "@kg/qr/orders";
import { ItemRow } from "./item-row";
import type { Category, ChangeCart } from "./types";

/** The search, over the whole screen: words to tap while nothing is typed, then what matches as the guest types. */
export function SearchPage({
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
