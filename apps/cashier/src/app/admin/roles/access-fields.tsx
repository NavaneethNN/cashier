"use client";

/** Parts of the permission forms: a role's (Admin → Roles) and one person's (Admin → Staff). */
import { Check, Eye, KeyRound, LogIn, Pencil, ReceiptText, ShieldCheck } from "lucide-react";
import { cn } from "cn";
import { Switch } from "@kg/ui/switch";
import { type Access, AREAS, can, homePath, type Level, MY_CASH_PATH, NO_ACCESS_PATH, openAreas, ORDERS_PATH, pinSetByAdmin } from "@/lib/permissions";
import { toggleSection } from "@/lib/qr/made-in";
import type { SectionOption } from "@kg/qr/section-people";

const LEVELS: { value: Level | null; label: string }[] = [
  { value: null, label: "No access" },
  { value: "READ", label: "Read only" },
  { value: "EDIT", label: "Edit" },
];

/** What each work switch means, in the words shown beside it. */
export const WORK = {
  onRoster: "They get a section and a shift on the Duty Roster each day, and open My duties after signing in.",
  countsStock: "They count opening and closing stock in the section they are rostered in, if that section counts stock.",
  teamLeader: "They are shown as TL on the roster and the duty sheets.",
  declaresCash: "They declare their own cash and card at the end of their duty. Someone else with Edit on Cash & Card checks and locks it.",
  locksStock: "They lock and unlock closing sheets, and close and reopen staff counts. Locked figures can no longer be changed.",
  cancelsOrders: "They cancel open orders with a reason. The app never sends money back: the guest gets cash, and the office is told.",
} as const;

/** No access, Read only or (where the page has something to change) Edit. */
export function LevelPicker({ area: a, level, onLevel }: { area: (typeof AREAS)[number]; level: Level | null; onLevel: (level: Level | null) => void }) {
  const levels = LEVELS.filter((l) => l.value !== "EDIT" || a.edit);
  return (
    <div
      role="radiogroup"
      aria-label={a.label}
      className={cn("grid gap-0.5 rounded-lg border bg-muted/60 p-0.5", levels.length === 3 ? "grid-cols-3" : "grid-cols-2")}
    >
      {levels.map((l) => (
        <button
          key={l.label}
          type="button"
          role="radio"
          aria-checked={level === l.value}
          onClick={() => onLevel(l.value)}
          className={cn(
            "h-8 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors",
            level !== l.value
              ? "border-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground"
              : l.value === "EDIT"
                ? "border-primary/30 bg-primary/10 font-semibold text-primary shadow-sm"
                : "bg-card font-semibold shadow-sm",
          )}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

export const sectionList = (ids: readonly string[], sections: readonly SectionOption[]) =>
  ids.map((id) => sections.find((s) => s.id === id)?.name ?? "a section not in use").join(", ");

/** Whose QR orders a role gets: by itself (the roster's section, or all for the office), or only the sections picked. */
export function OrderSections({
  picked,
  sections,
  onRoster,
  onChange,
}: {
  picked: string[];
  sections: SectionOption[];
  onRoster: boolean;
  onChange: (ids: string[]) => void;
}) {
  // One no longer in use is still listed, so it can be taken off.
  const gone = picked.filter((id) => !sections.some((s) => s.id === id)).map((id) => ({ id, name: "Section not in use" }));
  const choices = [{ id: null, name: onRoster ? "Their section that day" : "Every section" }, ...sections, ...gone];
  return (
    <div className="grid gap-2 rounded-lg border bg-muted/40 p-3" role="group" aria-labelledby="role-order-sections" data-testid="role-order-sections">
      <p id="role-order-sections" className="text-sm font-medium">
        Which section&apos;s orders?
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {choices.map((c) => {
          const on = c.id === null ? picked.length === 0 : picked.includes(c.id);
          return (
            <button
              key={c.id ?? "auto"}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => onChange(c.id === null ? [] : toggleSection(picked, c.id))}
              className={cn(
                "flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                on ? "border-primary bg-primary font-medium text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted",
              )}
            >
              {on && <Check className="size-4 shrink-0" aria-hidden />}
              {c.name}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {picked.length > 0
          ? "They get only these sections' orders and alerts, whatever the Duty Roster says (none on their week off)."
          : onRoster
            ? "They get the orders of the section the Duty Roster puts them in. Pick a section to always give them that one."
            : "They get every section's orders. Pick one or more to give them only those."}
      </p>
    </div>
  );
}

const HOME_LABEL: Record<string, string> = {
  "/staff": "My duties",
  "/admin": "the Dashboard",
  [ORDERS_PATH]: "the Orders screen",
  [MY_CASH_PATH]: "My Cash",
  [NO_ACCESS_PATH]: "a page saying nothing is open yet",
};

/** Everything the role will allow, read back in plain words before it is saved. */
export function Summary({ access, sections, title = "People with this role" }: { access: Access; sections: SectionOption[]; title?: string }) {
  const areas = openAreas(access);
  const edit = areas.filter((a) => a.edit && can(access, a.key, "EDIT"));
  const read = areas.filter((a) => !edit.includes(a));
  const work = [
    access.onRoster && "on the Duty Roster",
    access.countsStock && "counts stock",
    access.teamLeader && "team leader",
    access.declaresCash && "declares own cash",
    access.locksStock && "locks and unlocks the stock closing",
    access.cancelsOrders && "cancels QR orders",
  ].filter((x): x is string => typeof x === "string");
  const home = homePath(access);
  return (
    <section className="grid gap-2 rounded-xl border bg-muted/40 p-3 text-sm" aria-labelledby="role-summary" data-testid="role-summary">
      <h3 id="role-summary" className="font-semibold">
        {title}
      </h3>
      <ul className="grid gap-1.5">
        <SummaryLine icon={<LogIn className="size-3.5" />}>Open {HOME_LABEL[home] ?? home} after signing in.</SummaryLine>
        {edit.length > 0 && <SummaryLine icon={<Pencil className="size-3.5" />}>Can change: {edit.map((a) => a.label).join(", ")}.</SummaryLine>}
        {read.length > 0 && <SummaryLine icon={<Eye className="size-3.5" />}>Can only look at: {read.map((a) => a.label).join(", ")}.</SummaryLine>}
        {work.length > 0 && <SummaryLine icon={<ShieldCheck className="size-3.5" />}>Floor work: {work.join(", ")}.</SummaryLine>}
        {can(access, "qr_orders") && (
          <SummaryLine icon={<ReceiptText className="size-3.5" />}>
            {can(access, "qr_orders", "EDIT") ? "Receive" : "See"} QR orders of{" "}
            {access.orderSections.length > 0
              ? `${sectionList(access.orderSections, sections)} only`
              : access.onRoster
                ? "the section they are in that day"
                : "every section"}
            .
          </SummaryLine>
        )}
        <SummaryLine icon={<KeyRound className="size-3.5" />}>
          {pinSetByAdmin(access)
            ? "An admin sets their PIN in Staff, because they open office pages, declare cash or change QR orders."
            : "They choose their own PIN the first time they sign in."}
        </SummaryLine>
      </ul>
      {home === NO_ACCESS_PATH && <p className="text-warning">They can sign in but will not be able to open anything.</p>}
    </section>
  );
}

function SummaryLine({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden>
        {icon}
      </span>
      <span>{children}</span>
    </li>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
  testId,
  icon,
  className,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  testId: string;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("flex items-start gap-3 text-sm", disabled && "opacity-60", className)}>
      <Switch className="mt-0.5" checked={checked} onCheckedChange={onChange} disabled={disabled} data-testid={testId} aria-label={label} />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 font-medium">
          {icon}
          {label}
        </span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
