"use client";

import { useEffect, useState } from "react";
import { Check, CopyPlus, Repeat2, Sparkles, X } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import { type GuestUpsell, upsellExtra, upsellHeadline } from "@kg/qr/upsell";
import { CategoryArt } from "@/components/category-icon";
import type { Found } from "@/lib/menu";
import { photoUrl } from "./menu-item";

/** Where on the page an item was added from, so its suggestion shows right there. */
export type Place = "list" | "search" | "rail" | "sheet";

/** The suggestion on show: the rule, the cart line that was added, where, and whether the guest took it. */
export type Offer = { rule: GuestUpsell; fromKey: string; place: Place; taken: boolean };

/** The price of a cart line (an item, or one size of it), or null when it isn't on the menu. */
export function linePrice(items: ReadonlyMap<string, Found>, itemId: string, sizeId: string | null): number | null {
  const item = items.get(itemId)?.item;
  if (!item) return null;
  if (!sizeId) return item.sizes.length ? null : item.pricePaise;
  return item.sizes.find((s) => s.id === sizeId)?.pricePaise ?? null;
}

/**
 * The premium suggestion under an item just added, as the delivery apps show it: a line of words, the
 * suggested item with its photo and price (and what it costs over the guest's pick), and Replace or Add.
 * It opens softly below the item; once taken it says what changed and folds away. `pointAt`: where its
 * little arrow points, under the item's ADD button.
 */
export function UpsellOffer({
  offer,
  items,
  onTake,
  onClose,
  onGone,
  pointAt = "right",
}: {
  offer: Offer;
  items: ReadonlyMap<string, Found>;
  onTake: () => void;
  onClose: () => void;
  /** It has folded away after being taken. */
  onGone: () => void;
  pointAt?: "right" | "left" | "none";
}) {
  const { rule, taken } = offer;
  const found = items.get(rule.to.itemId);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!taken) return;
    const timer = setTimeout(() => setLeaving(true), 1500);
    return () => clearTimeout(timer);
  }, [taken]);
  if (!found) return null;
  const { item, category } = found;
  const size = rule.to.sizeId ? item.sizes.find((s) => s.id === rule.to.sizeId) : null;
  const toPaise = linePrice(items, rule.to.itemId, rule.to.sizeId);
  const [fromItemId, fromSizeId] = offer.fromKey.split("|");
  const fromPaise = linePrice(items, fromItemId!, fromSizeId ?? null);
  const extra = toPaise !== null && fromPaise !== null ? upsellExtra(rule.action, fromPaise, toPaise) : null;
  const name = size ? `${item.name} (${size.name})` : item.name;
  const replace = rule.action === "replace";
  const Icon = replace ? Repeat2 : CopyPlus;

  return (
    <div
      className="offer"
      data-leaving={leaving ? "" : undefined}
      onAnimationEnd={(e) => leaving && e.target === e.currentTarget && onGone()}
      data-testid="guest-upsell"
    >
      <div className="min-h-0 overflow-hidden">
        <div className="relative pt-2.5">
          {pointAt !== "none" && (
            <span
              className={cn("offer-point absolute top-[5px] size-3 rotate-45 rounded-[2px]", pointAt === "right" ? "right-[3.25rem]" : "left-10")}
              aria-hidden
            />
          )}
          <div className="offer-card rounded-2xl p-3.5" role="region" aria-label={upsellHeadline(rule)}>
            {taken ? (
              <p role="status" className="flex min-h-[4.25rem] items-center gap-3 font-display text-[15px] font-bold" data-testid="guest-upsell-done">
                <span className="gold flex size-8 shrink-0 items-center justify-center rounded-full">
                  <Check className="size-4" strokeWidth={3} />
                </span>
                <span className="min-w-0 flex-1">{replace ? `Swapped for ${name}` : `${name} added`}</span>
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <Sparkles className="size-4 shrink-0 text-(--highlight)" aria-hidden />
                  <p className="font-display min-w-0 flex-1 text-[15px] leading-snug font-extrabold">{upsellHeadline(rule)}</p>
                  <button
                    type="button"
                    className="-my-2 -mr-2 flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground"
                    aria-label="No thanks"
                    onClick={onClose}
                    data-testid="guest-upsell-close"
                  >
                    <X className="size-[18px]" />
                  </button>
                </div>
                <div className="mt-2.5 flex items-center gap-3 rounded-xl bg-black/25 p-2 ring-1 ring-white/6">
                  {item.photoId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photoUrl(item.photoId)} alt="" className="dim size-14 shrink-0 rounded-lg bg-muted object-cover" />
                  ) : (
                    <span className="size-14 shrink-0 overflow-hidden rounded-lg">
                      <CategoryArt name={category} className="size-full" icon="size-6" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="font-display line-clamp-2 text-[15px] leading-snug font-bold">{name}</span>
                    <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[13px] tabular-nums">
                      {toPaise !== null && <span className="font-semibold text-foreground/85">{formatRupeesShort(toPaise)}</span>}
                      {extra !== null && extra > 0 && (
                        <span className="font-bold text-(--highlight)">
                          {replace ? `only ${formatRupeesShort(extra)} more` : `+ ${formatRupeesShort(extra)}`}
                        </span>
                      )}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="raised press font-display flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[14px] font-extrabold tracking-wide text-(--highlight) shadow-md shadow-black/40 ring-1 ring-primary/55"
                    onClick={onTake}
                    aria-label={replace ? `Replace with ${name}` : `Add ${name}`}
                    data-testid="guest-upsell-take"
                  >
                    <Icon className="size-4" strokeWidth={2.5} aria-hidden />
                    {replace ? "Replace" : "Add"}
                  </button>
                </div>
                {replace && <p className="mt-2 text-[12px] text-muted-foreground">Same quantity. You can change it in your cart.</p>}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
