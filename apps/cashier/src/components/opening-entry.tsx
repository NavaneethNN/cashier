"use client";

import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Check, CircleAlert, ClipboardList, CircleDashed, History, Info, Loader2, Lock, Save, Search, X } from "lucide-react";
import { cn } from "cn";
import { clearOpening, saveOpening } from "@/actions/openings";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DayNav, Segmented } from "@/components/day-nav";
import { startNavigationProgress } from "@/components/navigation-progress";
import { ScrollPanel } from "@/components/scroll-panel";
import { StickyBar } from "@/components/sticky-bar";
import { usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";
import { useAction } from "@/hooks/use-action";
import { type CountShift, SHIFT_LABEL, shiftParam } from "@/lib/count-shift";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { openingText } from "@/lib/physical-opening";
import { formatQuantity } from "@kg/core/quantity";
import { toQuery } from "@/lib/search-params";

/** One section and shift on the physical opening screen (see getOpeningScreen). */
export type OpeningCardData = {
  sectionId: string;
  section: string;
  slug: string;
  shift: CountShift;
  products: { id: string; name: string; unit: string; split: "common" | "separate" | null }[];
  saved: { figures: Record<string, number>; by: string | null; at: string } | null;
  carried: { figures: Record<string, number>; label: string; by: string | null } | null;
  carriedFrom: string;
  /** Closing counts some products carry from that are not submitted yet (those products stay blank). */
  pending: string[];
  locked: boolean;
  version: string | null;
};

/** What a section's form reports to the tabs. */
type SheetState = { dirty: number; filled: number };

const cardKey = (c: Pick<OpeningCardData, "sectionId" | "shift">) => `${c.sectionId}:${c.shift}`;
const shortShift = (s: CountShift) => SHIFT_LABEL[s].replace(" shift", "");

/** A short fingerprint of the figures a card opens with. */
function figuresKey(card: OpeningCardData): string {
  const text = JSON.stringify(card.saved ? card.saved.figures : (card.carried?.figures ?? {}));
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The figures a form opens with: what was saved, else what carries forward. */
function startingFigures(card: OpeningCardData): Record<string, string> {
  const from = card.saved?.figures ?? card.carried?.figures ?? {};
  return Object.fromEntries(card.products.map((p) => [p.id, openingText(from[p.id])]));
}

const draftKey = (date: string, card: OpeningCardData) => `opening:${date}:${card.sectionId}:${card.shift}`;

type Tone = "locked" | "dirty" | "saved" | "carried" | "missing";

function statusOf(card: OpeningCardData, state: SheetState | undefined): { tone: Tone; label: string } {
  if (card.locked) return { tone: "locked", label: "Locked" };
  if (state && state.dirty > 0) return { tone: "dirty", label: "Unsaved" };
  if (card.saved) return { tone: "saved", label: "Saved" };
  if (card.carried) return { tone: "carried", label: "From closing" };
  return { tone: "missing", label: "Not entered" };
}

function StatusIcon({ tone }: { tone: Tone }) {
  if (tone === "locked") return <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />;
  if (tone === "dirty") return <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-hidden />;
  if (tone === "saved") return <Check className="size-3.5 shrink-0 text-success" aria-hidden />;
  if (tone === "carried") return <CircleDashed className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />;
  return <CircleAlert className="size-3.5 shrink-0 text-warning" aria-hidden />;
}

function ModeNote({ text, className }: { text: string; className?: string }) {
  return (
    <p className={cn("flex gap-2 text-xs leading-relaxed text-muted-foreground", className)} data-testid="operation-mode-note">
      <Info className="mt-0.5 size-3.5 shrink-0" />
      <span>{text} Figures from the closing count are filled in until you save. Leave a product blank if it was not counted.</span>
    </p>
  );
}

/**
 * The physical opening workspace: a sticky bar with the date, Morning / Evening and one tab
 * per section, and below it the open section's products. Every section of both shifts stays
 * mounted (only the open one shows), so figures typed in Gold are still there after a look
 * at the Kitchen. The open shift and section are kept in the address, for reloads.
 */
export function OpeningWorkspace({
  date,
  today,
  basePath,
  initialShift,
  initialSection,
  modeNote,
  cards,
  shiftProducts,
  initialView = "figures",
}: {
  date: string;
  today: string;
  basePath: string;
  initialShift: CountShift;
  initialSection: string | null;
  modeNote: string;
  cards: OpeningCardData[];
  /** Operation 2: the Shift products panel, shown as a second tab. */
  shiftProducts?: ReactNode;
  initialView?: "figures" | "products";
}) {
  const router = useRouter();
  const sections = useMemo(() => {
    const seen = new Map<string, { id: string; slug: string }>();
    for (const c of cards) if (!seen.has(c.sectionId)) seen.set(c.sectionId, { id: c.sectionId, slug: c.slug });
    return [...seen.values()];
  }, [cards]);
  const [shift, setShift] = useState<CountShift>(initialShift);
  const [sectionId, setSectionId] = useState<string | undefined>(() => (sections.find((s) => s.slug === initialSection) ?? sections[0])?.id);
  const [states, setStates] = useState<Record<string, SheetState>>({});
  const report = useCallback((key: string, state: SheetState) => {
    setStates((all) => (all[key]?.dirty === state.dirty && all[key]?.filled === state.filled ? all : { ...all, [key]: state }));
  }, []);

  const [view, setView] = useState<"figures" | "products">(shiftProducts ? initialView : "figures");
  const slug = sections.find((s) => s.id === sectionId)?.slug;
  // Keep the open view, shift and section in the address (no reload), so a refresh reopens them.
  useEffect(() => {
    window.history.replaceState(
      window.history.state,
      "",
      `${basePath}${toQuery({ date, shift: shiftParam(shift), section: slug, view: view === "products" ? "products" : undefined })}`,
    );
  }, [basePath, date, shift, slug, view]);

  const anyDirty = Object.values(states).some((s) => s.dirty > 0);
  useEffect(() => {
    if (!anyDirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [anyDirty]);

  const go = (d: string) => {
    startNavigationProgress();
    router.push(`${basePath}${toQuery({ date: d, shift: shiftParam(shift), section: slug })}`);
  };
  const open = (s: CountShift, id: string) => {
    setShift(s);
    setSectionId(id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const shiftCards = cards.filter((c) => c.shift === shift);
  const dirtyIn = (s: CountShift) => cards.some((c) => c.shift === s && (states[cardKey(c)]?.dirty ?? 0) > 0);

  const figures = view === "figures";
  return (
    <div className="space-y-4">
      {shiftProducts && (
        <nav className="-mt-2 flex gap-1 border-b" aria-label="Physical opening view">
          {(
            [
              { key: "figures", label: "Opening figures", hint: "by section and shift", icon: ClipboardList },
              { key: "products", label: "Shift products", hint: "common or separate", icon: ArrowLeftRight },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setView(t.key)}
              aria-current={view === t.key ? "page" : undefined}
              data-testid={`opening-view-${t.key}`}
              className={cn(
                "-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
                view === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              <t.icon className={cn("size-4", view === t.key && "text-primary")} />
              {t.label}
              <span className="hidden text-xs font-normal text-muted-foreground sm:inline">{t.hint}</span>
            </button>
          ))}
        </nav>
      )}
      {shiftProducts && <div hidden={figures}>{shiftProducts}</div>}
      <StickyBar testId="opening-bar" className={figures ? undefined : "hidden"}>
        <div className="flex flex-wrap items-center gap-2">
          <DayNav date={date} today={today} max={today} go={go} className="mr-auto" />
          <Segmented
            label="Shift"
            value={shift}
            onChange={setShift}
            className="w-full sm:w-auto"
            options={(["MORNING", "EVENING"] as const).map((s) => ({
              value: s,
              testId: `opening-shift-${s.toLowerCase()}`,
              label: (
                <>
                  {shortShift(s)}
                  <span className="hidden sm:inline">opening</span>
                </>
              ),
              badge: dirtyIn(s) && s !== shift ? <span className="size-1.5 rounded-full bg-amber-500" aria-label="unsaved changes" /> : undefined,
            }))}
          />
        </div>
        {/* Section tabs: one tap to any section, with how far each one is. */}
        <nav className="mt-3 grid grid-cols-4 gap-1.5 sm:flex" aria-label="Section">
          {shiftCards.map((c) => {
            const key = cardKey(c);
            const st = statusOf(c, states[key]);
            const filled = states[key]?.filled ?? 0;
            const active = c.sectionId === sectionId;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSectionId(c.sectionId)}
                aria-current={active ? "page" : undefined}
                data-testid={`opening-tab-${c.slug}`}
                className={cn(
                  "flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-lg border px-2 py-1.5 text-left transition-colors sm:px-3 sm:py-2",
                  active ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-card hover:bg-muted/60",
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className={cn("truncate text-sm font-semibold", active && "text-primary")}>{c.section}</span>
                  <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
                    {filled}/{c.products.length}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <StatusIcon tone={st.tone} />
                  <span className="hidden sm:inline">{st.label}</span>
                  <span className="tabular-nums sm:hidden">
                    {filled}/{c.products.length}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>
      </StickyBar>

      {cards.length === 0 ? (
        <p hidden={!figures} className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          No sections to show.
        </p>
      ) : (
        <div hidden={!figures} className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="min-w-0">
            {cards.map((card) => (
              // Keyed by what the form opens with, so new saved or carried figures replace stale ones.
              <OpeningSheet
                key={`${cardKey(card)}:${card.version ?? "new"}:${figuresKey(card)}`}
                date={date}
                card={card}
                hidden={card.shift !== shift || card.sectionId !== sectionId}
                onState={report}
              />
            ))}
          </div>
          <aside className="hidden space-y-3 xl:block" aria-label="All sections">
            <div className="rounded-xl border bg-card shadow-xs">
              <h2 className="border-b px-3 py-2.5 text-sm font-semibold">This day at a glance</h2>
              {(["MORNING", "EVENING"] as const).map((s) => (
                <div key={s} className="border-b px-2 py-2 last:border-b-0">
                  <p className="mb-1 px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{shortShift(s)}</p>
                  <ul>
                    {cards
                      .filter((c) => c.shift === s)
                      .map((c) => {
                        const st = statusOf(c, states[cardKey(c)]);
                        const active = s === shift && c.sectionId === sectionId;
                        return (
                          <li key={cardKey(c)}>
                            <button
                              type="button"
                              onClick={() => open(s, c.sectionId)}
                              className={cn(
                                "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted",
                                active && "bg-muted font-medium",
                              )}
                            >
                              <span>{c.section}</span>
                              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                {st.label} <StatusIcon tone={st.tone} />
                              </span>
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                </div>
              ))}
            </div>
            <ModeNote text={modeNote} className="px-1" />
          </aside>
        </div>
      )}
      {figures && <ModeNote text={modeNote} className="xl:hidden" />}
    </div>
  );
}

/**
 * The physical opening of one section and shift: a figure per product (sums such as 10+2
 * allowed, blank = not counted), prefilled with what was saved or, until then, with the
 * closing count it carries forward from. Unsaved figures stay on this device.
 */
function OpeningSheet({
  date,
  card,
  hidden,
  onState,
}: {
  date: string;
  card: OpeningCardData;
  hidden: boolean;
  onState: (key: string, state: SheetState) => void;
}) {
  const router = useRouter();
  const key = draftKey(date, card);
  const initial = useMemo(() => startingFigures(card), [card]);
  const [figures, setFigures] = useState<Record<string, string>>(initial);
  const [typed, setTyped] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [query, setQuery] = useState("");
  const [blankOnly, setBlankOnly] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const save = useAction(saveOpening);
  const { canEdit } = usePermit();
  const clear = useAction(clearOpening);
  const errors = save.fieldErrors;

  // Figures typed on this device over the same saved version, kept after a reload: offered back.
  const hasDraft = useHasDraft(card.locked ? null : key, card.version);

  const changed = card.products.filter((p) => (figures[p.id] ?? "") !== (initial[p.id] ?? "")).length;
  const filled = card.products.filter((p) => (figures[p.id] ?? "").trim() !== "").length;
  useEffect(() => onState(cardKey(card), { dirty: changed, filled }), [onState, card, changed, filled]);

  const set = (id: string, value: string) => {
    const next = { ...figures, [id]: value };
    setFigures(next);
    setTyped(true);
    saveDraft(key, next, card.version);
  };

  const q = query.trim().toLowerCase();
  const shown = card.products.filter((p) => (!q || p.name.toLowerCase().includes(q)) && (!blankOnly || (figures[p.id] ?? "").trim() === ""));
  const blanks = card.products.length - filled;

  /** Enter moves to the next figure, like a spreadsheet; on the last one it goes to Save. */
  const nextField = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const inputs = [...(formRef.current?.querySelectorAll<HTMLInputElement>("input[data-figure]") ?? [])];
    const i = inputs.indexOf(e.currentTarget);
    if (i >= 0 && i < inputs.length - 1) inputs[i + 1].focus();
    else formRef.current?.querySelector<HTMLButtonElement>("button[type=submit]")?.focus();
  };

  const status = card.locked ? (
    <span className="flex items-center gap-1.5">
      <Lock className="size-3.5" /> Closing locked: this opening can no longer change
    </span>
  ) : card.saved ? (
    <span className="flex items-center gap-1.5">
      <Check className="size-3.5 text-success" /> Saved{card.saved.by ? ` by ${card.saved.by}` : ""} · {card.saved.at}
    </span>
  ) : card.carried ? (
    <span className="flex items-start gap-1.5 text-amber-700">
      <CircleDashed className="mt-0.5 size-3.5 shrink-0" />
      <span>
        Not saved yet: filled from the {card.carried.label}
        {card.pending.length > 0 && <> · waiting for the {card.pending.join(" and ")}, so those products are blank</>}
      </span>
    </span>
  ) : (
    <span className="flex items-center gap-1.5 text-amber-700">
      <CircleAlert className="size-3.5 shrink-0" /> Not entered yet (waiting for the {card.carriedFrom})
    </span>
  );

  return (
    <section
      hidden={hidden}
      data-scroll-frame
      className="overflow-hidden rounded-xl border bg-card shadow-xs"
      data-testid={`opening-${card.section.toLowerCase()}-${card.shift.toLowerCase()}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">
            {card.section} <span className="font-normal text-muted-foreground">· {shortShift(card.shift)} opening</span>
          </h2>
          <div className="text-xs text-muted-foreground">{status}</div>
        </div>
        {card.products.length > 0 && (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative flex-1 sm:w-56 sm:flex-none">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a product"
                className="h-9 pr-8 pl-8"
                aria-label={`Find a product in ${card.section}`}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              aria-pressed={blankOnly}
              onClick={() => setBlankOnly((v) => !v)}
              className={cn(
                "h-9 shrink-0 rounded-lg border px-3 text-xs font-medium whitespace-nowrap",
                blankOnly ? "border-primary bg-primary/10 text-primary" : "bg-card text-muted-foreground hover:bg-muted",
              )}
            >
              Blank only <span className="tabular-nums opacity-70">{blanks}</span>
            </button>
          </div>
        )}
      </header>

      {card.products.length === 0 ? (
        <p className="p-6 text-sm text-muted-foreground">No Stock Closing products are set for this section.</p>
      ) : (
        <form
          ref={formRef}
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save.run({ date, sectionId: card.sectionId, shift: card.shift, figures, base: card.version })) {
              clearDraft(key);
              setTyped(false);
              router.refresh();
            }
          }}
        >
          {canEdit && hasDraft && !typed && (
            <div className="flex flex-wrap items-center gap-2 border-b bg-amber-50 px-4 py-2 text-xs text-amber-900">
              <CircleAlert className="size-3.5" /> Figures typed on this device were not saved.
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setFigures({ ...initial, ...(loadDraft<Record<string, string>>(key, card.version) ?? {}) });
                  setTyped(true);
                }}
              >
                Show them
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => clearDraft(key)}>
                Discard
              </Button>
            </div>
          )}
          {canEdit && !card.locked && !card.saved && card.pending.length > 0 && (
            <p className="flex items-start gap-1.5 border-b bg-amber-50 px-4 py-2 text-xs text-amber-900" data-testid="opening-pending-note">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                Saving now keeps the products still waiting for the {card.pending.join(" and ")} as you leave them (blank: not counted). To carry them forward,
                save after it is submitted.
              </span>
            </p>
          )}
          <ScrollPanel testId="opening-scroll" reserve={48}>
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-muted shadow-[0_1px_0_var(--border)]">
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="w-10 py-2 pl-4 font-medium">#</th>
                  <th className="py-2 pr-2 font-medium">Product</th>
                  <th className="w-20 py-2 pr-3 text-right font-medium sm:w-28">
                    <span className="hidden sm:inline">Closing count</span>
                    <span className="sm:hidden">Closing</span>
                  </th>
                  <th className="w-28 py-2 pr-4 text-right font-medium sm:w-36">Opening</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {shown.map((p) => {
                  const carried = card.carried?.figures[p.id];
                  const value = figures[p.id] ?? "";
                  const edited = value !== (initial[p.id] ?? "");
                  const differs = carried !== undefined && value.trim() !== "" && value.trim() !== openingText(carried);
                  return (
                    <tr key={p.id} className={cn("transition-colors hover:bg-muted/30", edited && "bg-amber-50/70")}>
                      <td className="py-1.5 pl-4 text-xs text-muted-foreground tabular-nums">{card.products.indexOf(p) + 1}</td>
                      <td className="py-1.5 pr-2">
                        <label htmlFor={`${key}:${p.id}`} className="block">
                          <span className="block font-medium break-words">{p.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {/* Unit, and Common / Separate (Operation 2 with both kinds): only those there are, dot-separated. */}
                            {[
                              p.unit.trim() ? <span key="unit">{p.unit}</span> : null,
                              p.split ? (
                                <span
                                  key="split"
                                  className={p.split === "separate" ? "font-medium text-amber-700" : undefined}
                                  data-testid={`opening-split-${p.name}`}
                                >
                                  {p.split === "common" ? "Common" : "Separate per shift"}
                                </span>
                              ) : null,
                            ]
                              .filter((part) => part !== null)
                              .flatMap((part, i) => (i === 0 ? [part] : [" · ", part]))}
                          </span>
                          {errors[p.id] && <span className="block text-xs text-destructive">{errors[p.id]}</span>}
                        </label>
                      </td>
                      <td
                        className={cn("py-1.5 pr-3 text-right tabular-nums", differs ? "font-medium text-amber-700" : "text-muted-foreground")}
                        title={differs ? "The opening differs from the closing count" : undefined}
                      >
                        {carried !== undefined ? formatQuantity(carried) : "–"}
                      </td>
                      <td className="py-1.5 pr-4">
                        <Input
                          id={`${key}:${p.id}`}
                          data-figure
                          value={value}
                          onChange={(e) => set(p.id, e.target.value)}
                          onKeyDown={nextField}
                          onFocus={(e) => e.currentTarget.select()}
                          enterKeyHint="next"
                          inputMode="decimal"
                          autoComplete="off"
                          disabled={!canEdit || card.locked}
                          aria-invalid={Boolean(errors[p.id]) || undefined}
                          className={cn("h-9 w-full text-right font-medium tabular-nums", errors[p.id] && "border-destructive")}
                          data-testid={`opening-input-${p.name}`}
                        />
                      </td>
                    </tr>
                  );
                })}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-sm text-muted-foreground">
                      {blankOnly && !q ? "Every product has a figure." : "No product matches."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </ScrollPanel>
          {canEdit && !card.locked && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-card px-4 py-3">
              <p className="text-xs text-muted-foreground" aria-live="polite" data-testid="opening-save-state">
                {changed > 0 ? (
                  <span className="font-medium text-amber-700">
                    {changed} {changed === 1 ? "change" : "changes"} not saved
                  </span>
                ) : card.saved ? (
                  "No changes since the last save"
                ) : (
                  `${filled} of ${card.products.length} products have a figure`
                )}
              </p>
              <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
                {card.saved && (
                  <Button type="button" variant="ghost" onClick={() => setClearing(true)} disabled={save.pending || clear.pending}>
                    <History /> <span className="hidden sm:inline">Use closing figures</span>
                    <span className="sm:hidden">Reset</span>
                  </Button>
                )}
                <Button type="submit" size="lg" disabled={save.pending || (Boolean(card.saved) && changed === 0) || filled === 0}>
                  {save.pending ? <Loader2 className="animate-spin" /> : <Save />} {card.saved ? "Save changes" : `Save ${card.section} opening`}
                </Button>
              </div>
            </div>
          )}
        </form>
      )}
      <ConfirmDialog
        open={clearing}
        onOpenChange={setClearing}
        title={`Remove the saved ${card.section} opening?`}
        description={
          card.carried
            ? `The sheet goes back to the ${card.carried.label}.`
            : `The sheet's physical opening stays blank until the ${card.carriedFrom} ${card.carriedFrom.includes(" and ") ? "are" : "is"} submitted.`
        }
        confirmLabel="Remove"
        destructive
        pending={clear.pending}
        onConfirm={async () => {
          if (await clear.run({ date, sectionId: card.sectionId, shift: card.shift, base: card.version })) {
            clearDraft(key);
            setClearing(false);
            router.refresh();
          }
        }}
      />
    </section>
  );
}
