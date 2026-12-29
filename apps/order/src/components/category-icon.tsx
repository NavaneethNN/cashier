import { CakeSlice, Coffee, Croissant, CupSoda, GlassWater, IceCreamCone, type LucideIcon, Milk, Pizza, Popcorn, Popsicle, Soup, Utensils } from "lucide-react";

/** The first that fits the category's name. Categories are the office's to name, so there is one for any other too. */
const ICONS: [RegExp, LucideIcon][] = [
  [/popcorn/i, Popcorn],
  [/ice.?cream|kulfi/i, IceCreamCone],
  [/dessert|sweet|cake|brownie/i, CakeSlice],
  [/corn.?dog/i, Popsicle],
  [/hot|coffee|\btea\b/i, Coffee],
  [/packaged|bottle|water/i, Milk],
  [/soft|soda|cola/i, CupSoda],
  [/drink|juice|shake|mocktail|beverage/i, GlassWater],
  [/chaat|soup|noodle|rice/i, Soup],
  [/finger|snack|puff|starter/i, Croissant],
  [/main|meal|pizza|burger/i, Pizza],
];

/** A category's picture, drawn in a thin gold line (the gradient is GoldLine's). */
export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS.find(([fits]) => fits.test(name))?.[1] ?? Utensils;
  return <Icon className={className} stroke="url(#gold-line)" strokeWidth={1.4} aria-hidden />;
}

/** The gold the icons are drawn with: once on a page that has them. */
export function GoldLine() {
  return (
    <svg className="absolute size-0" aria-hidden>
      {/* In the icon's own units, so its straight lines get it as well. */}
      <linearGradient id="gold-line" gradientUnits="userSpaceOnUse" x1="4" y1="2" x2="18" y2="22">
        <stop stopColor="#f6e6bb" />
        <stop offset="0.55" stopColor="#dcbb6e" />
        <stop offset="1" stopColor="#b98f3f" />
      </linearGradient>
    </svg>
  );
}
