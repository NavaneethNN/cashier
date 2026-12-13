"use client";

import type { CountShift } from "@/lib/count-shift";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronLeft,
  FlaskConical,
  PackageX,
  RotateCcw,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LogoutButton } from "@/components/logout-button";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  practiceClosing,
  practiceEdit,
  practiceOpening,
  readPracticeEntry,
  type PracticeEntry,
  type PracticeProduct,
  type PracticeResult,
} from "@/lib/practice";
import { formatTime } from "@/lib/dates";
import type { LiveStage } from "@/lib/live-types";
import { CountForm } from "../../[section]/count-form";
import { CompletedSummary, StepInfo } from "../../[section]/count-parts";
import { EditableCounts } from "../../[section]/edit-counts";
import {
  LiveCounted,
  LiveContext,
  type LiveApi,
} from "../../[section]/live-provider";
import {
  PracticeContext,
  type PracticeApi,
} from "../../[section]/practice-context";

/** Practice counts are not tied to a shift; they use the evening closing flow. */
const PRACTICE_SHIFT: CountShift = "EVENING";

type Props = {
  userId: string;
  me: string;
  section: { id: string; slug: string; name: string };
  businessDate: string;
  countOrder: string[];
  products: PracticeProduct[];
};

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage full or disabled: practice still works for this visit */
  }
}

export function PracticeSession({
  userId,
  me,
  section,
  businessDate,
  countOrder,
  products,
}: Props) {
  const base = `kgc:practice:${userId}:${section.slug}`;
  const entryKey = `${base}:entry`;
  const orderKey = `${base}:order`;
  const liveKey = (stage: LiveStage) => `${base}:live:${stage}`;

  const [loaded, setLoaded] = useState(false);
  const [entry, setEntryState] = useState<PracticeEntry | null>(null);
  const [order, setOrder] = useState<string[]>(countOrder);
  const [wantsOpening, setWantsOpening] = useState(false);
  // Bumped to start the live counts of a stage afresh (after a submit or "start over").
  const [round, setRound] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const entryRef = useRef<PracticeEntry | null>(null);

  useEffect(() => {
    const saved = readPracticeEntry(load(entryKey));
    entryRef.current = saved;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the phone's saved practice after hydration
    setEntryState(saved);
    try {
      const o = JSON.parse(load(orderKey) ?? "null") as unknown;
      if (Array.isArray(o) && o.every((id) => typeof id === "string"))
        setOrder(o);
    } catch {}
    setLoaded(true);
  }, [entryKey, orderKey]);

  const setEntry = useCallback(
    (next: PracticeEntry | null) => {
      entryRef.current = next;
      setEntryState(next);
      save(entryKey, next ? JSON.stringify(next) : null);
    },
    [entryKey],
  );

  const finish = useCallback(
    (result: PracticeResult, clear: LiveStage[]) => {
      if (!result.ok) return result;
      setEntry(result.entry);
      for (const stage of clear) save(liveKey(stage), null);
      setWantsOpening(false);
      setRound((r) => r + 1);
      return { ok: true as const, message: result.message };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setEntry, base],
  );

  const api = useMemo<PracticeApi>(
    () => ({
      submitOpening: async ({ quantities }) =>
        finish(practiceOpening(entryRef.current, products, quantities), [
          "OPENING",
        ]),
      submitClosing: async ({ quantities }) => {
        const first = entryRef.current === null;
        // Closing without an opening ends the day: both stages' counts are dropped, as in the real count.
        return finish(
          practiceClosing(entryRef.current, products, quantities),
          first ? ["OPENING", "CLOSING"] : ["CLOSING"],
        );
      },
      edit: async (input) => finish(practiceEdit(entryRef.current, input), []),
      saveOrder: async (_sectionId, ids) => {
        setOrder(ids);
        save(orderKey, JSON.stringify(ids));
        return {
          ok: true,
          message: "Counting order saved on this phone (practice).",
        };
      },
    }),
    [finish, products, orderKey],
  );

  function startOver() {
    setEntry(null);
    save(liveKey("OPENING"), null);
    save(liveKey("CLOSING"), null);
    for (const mode of ["opening", "closing"])
      save(`kgc:practice:me:${section.slug}:${businessDate}:${mode}`, null);
    setWantsOpening(false);
    setRound((r) => r + 1);
    setConfirmReset(false);
  }

  const status = entry?.status ?? "PENDING";
  const stage: LiveStage | null =
    status === "PENDING" && products.length > 0
      ? wantsOpening
        ? "OPENING"
        : "CLOSING"
      : status === "OPENING_COMPLETED"
        ? "CLOSING"
        : null;
  const hasOpening = Boolean(entry?.openingAt);
  const closingDone = status === "COMPLETED";
  const total = entry ? entry.items.length : products.length;
  const editProps = entry && {
    shift: PRACTICE_SHIFT,
    sectionId: section.id,
    businessDate,
    version: entry.version,
    rows: entry.items,
  };

  return (
    <PracticeContext.Provider value={api}>
      <PracticeLive
        key={`${loaded}:${stage}:${round}`}
        storageKey={loaded && stage ? liveKey(stage) : null}
        me={me}
        stage={stage}
      >
        <div className="flex flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur supports-backdrop-filter:bg-card/80">
            <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-3 px-4">
              <div className="flex min-w-0 items-center gap-1">
                <Link
                  href="/staff/practice"
                  className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Back to practice counting"
                >
                  <ChevronLeft className="size-5" />
                </Link>
                <Brand />
              </div>
              <LogoutButton iconOnly />
            </div>
          </header>

          <main className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-5 pb-36">
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4"
              data-testid="practice-banner"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <FlaskConical className="mt-0.5 size-5 shrink-0 text-warning" />
                <div className="min-w-0">
                  <p className="font-semibold">Practice mode</p>
                  <p className="text-sm text-muted-foreground">
                    Counts here are only for practice. They stay on this phone
                    and are never saved to the stock records or shown to the
                    admin.
                  </p>
                </div>
              </div>
              {(entry || stage) && (
                <Button variant="outline" onClick={() => setConfirmReset(true)}>
                  <RotateCcw /> Start over
                </Button>
              )}
            </div>

            <section className="rounded-2xl border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium tracking-widest text-primary uppercase">
                    {section.name} section · practice
                  </p>
                  <h1 className="mt-1 text-2xl font-semibold tracking-tight">
                    Practice count
                  </h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Counting as{" "}
                    <span className="font-medium text-foreground">{me}</span>
                  </p>
                </div>
                <StatusBadge status={status} />
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <StepInfo
                  label="Opening stock"
                  done={hasOpening}
                  pill={hasOpening ? "Done" : entry ? "Skipped" : "Optional"}
                  detail={
                    hasOpening ? (
                      `${me} · ${formatTime(entry!.openingAt)}`
                    ) : entry ? (
                      "Not counted (optional)"
                    ) : stage === "OPENING" ? (
                      <LiveCounted total={total} />
                    ) : (
                      "Optional — count it only if needed"
                    )
                  }
                />
                <StepInfo
                  label="Closing stock"
                  done={closingDone}
                  pill={closingDone ? "Done" : "Pending"}
                  detail={
                    closingDone ? (
                      `${me} · ${formatTime(entry!.closingAt)}`
                    ) : stage === "CLOSING" ? (
                      <LiveCounted total={total} />
                    ) : (
                      "Can be submitted without an opening count"
                    )
                  }
                />
              </div>
            </section>

            {!loaded ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }, (_, i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-xl" />
                ))}
              </div>
            ) : (
              <>
                {status === "PENDING" &&
                  (products.length === 0 ? (
                    <EmptyProducts />
                  ) : (
                    <>
                      <StageSwitch
                        opening={wantsOpening}
                        onSwitch={() => setWantsOpening((o) => !o)}
                      />
                      <CountForm
                        key={`${wantsOpening ? "opening" : "closing"}:${round}`}
                        mode={wantsOpening ? "opening" : "closing"}
                        sectionId={section.id}
                        sectionSlug={section.slug}
                        countOrder={order}
                        businessDate={businessDate}
                        shift={PRACTICE_SHIFT}
                        rows={products}
                      />
                    </>
                  ))}

                {status === "OPENING_COMPLETED" && editProps && (
                  <EditableCounts
                    {...editProps}
                    withClosing={false}
                    withOpening
                    prompt="Opening stock is submitted (practice). Found a mistake? You can edit it, just like the real count."
                    buttonLabel="Edit opening"
                  >
                    <CountForm
                      key={`closing:${round}`}
                      mode="closing"
                      sectionId={section.id}
                      sectionSlug={section.slug}
                      countOrder={order}
                      businessDate={businessDate}
                      shift={PRACTICE_SHIFT}
                      rows={entry!.items.map((i) => ({
                        productId: i.productId,
                        productName: i.productName,
                        unit: i.unit,
                        opening: i.opening,
                        adjustment: i.adjustment,
                      }))}
                    />
                  </EditableCounts>
                )}

                {status === "COMPLETED" && editProps && (
                  <EditableCounts
                    {...editProps}
                    withClosing
                    withOpening={hasOpening}
                    prompt="Practice counts are submitted. You can edit them, or start a new practice count."
                    buttonLabel="Edit counts"
                  >
                    <CompletedSummary items={entry!.items} />
                    <Button
                      size="lg"
                      variant="outline"
                      className="w-full"
                      onClick={() => setConfirmReset(true)}
                    >
                      <RotateCcw /> Start a new practice count
                    </Button>
                  </EditableCounts>
                )}
              </>
            )}
          </main>
        </div>

        <ConfirmDialog
          open={confirmReset}
          onOpenChange={setConfirmReset}
          title="Start a new practice count?"
          description="This practice count is cleared from this phone. Real stock counts are not affected."
          confirmLabel="Start over"
          onConfirm={startOver}
        />
      </PracticeLive>
    </PracticeContext.Provider>
  );
}

function StageSwitch({
  opening,
  onSwitch,
}: {
  opening: boolean;
  onSwitch: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3 py-2.5 text-sm">
      <span className="text-muted-foreground">
        {opening
          ? "Counting the opening stock (optional). The closing stock is counted after it."
          : "Opening stock is optional — the closing count alone is enough."}
      </span>
      <button
        type="button"
        onClick={onSwitch}
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        data-testid="stage-switch"
      >
        {opening ? "Skip opening, count closing" : "Count opening stock first"}
        <ArrowRight className="size-4" />
      </button>
    </div>
  );
}

function EmptyProducts() {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
      <PackageX className="size-8 text-muted-foreground" />
      <p className="font-medium">No products assigned yet</p>
      <p className="text-sm text-muted-foreground">
        Ask the administrator to add products to this section.
      </p>
    </div>
  );
}

/**
 * The counting screens' live context, kept on this phone: counts are saved as they are
 * typed (they survive a reload) but never sent anywhere.
 */
function PracticeLive({
  storageKey,
  me,
  stage,
  children,
}: {
  storageKey: string | null;
  me: string;
  stage: LiveStage | null;
  children: ReactNode;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    if (!storageKey) return {};
    try {
      const saved = JSON.parse(load(storageKey) ?? "null") as unknown;
      if (saved && typeof saved === "object" && !Array.isArray(saved)) {
        return Object.fromEntries(
          Object.entries(saved).filter(([, v]) => typeof v === "string"),
        ) as Record<string, string>;
      }
    } catch {}
    return {};
  });

  const setValue = useCallback(
    (productId: string, text: string) => {
      setValues((prev) => {
        const next = { ...prev, [productId]: text };
        if (storageKey) save(storageKey, JSON.stringify(next));
        return next;
      });
    },
    [storageKey],
  );

  const api = useMemo<LiveApi>(
    () => ({
      stage,
      online: true,
      values,
      activeNames: [],
      meta: (productId) => ({
        countedBy: (values[productId] ?? "").trim() ? me : null,
        claimedBy: null,
      }),
      setValue,
      commit: () => {},
      setFocus: () => {},
      claim: () => {},
    }),
    [stage, values, me, setValue],
  );

  return <LiveContext.Provider value={api}>{children}</LiveContext.Provider>;
}
