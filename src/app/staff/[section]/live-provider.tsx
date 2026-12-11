"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CloudOff, Users } from "lucide-react";
import type {
  LiveEntry,
  LiveRow,
  LiveSnapshot,
  LiveStage,
} from "@/lib/live-types";
import type { CountShift } from "@/lib/count-shift";
import { parseQuantity } from "@/lib/quantity";

/*
 * Live, shared counting. Several staff can count one section at the same time
 * on different phones (everyone allocated to the section):
 *  - every count is saved to the server shortly after it is typed (batched),
 *    and every device polls for changes every few seconds while visible;
 *  - the product someone is counting in Automatic mode is "claimed", so other
 *    devices skip it;
 *  - when anyone submits or edits, the other devices refresh automatically.
 * Text typed on this device always wins over remote updates for products it
 * is still editing, so nobody's input jumps while they type.
 */

const POLL_ACTIVE_MS = 2500;
const POLL_IDLE_MS = 6000;
const SAVE_DEBOUNCE_MS = 700;
const CLAIM_HEARTBEAT_MS = 25_000;
const OVERLAP_MS = 3000;
const RECENT_MS = 90_000;

type Meta = { countedBy: string | null; claimedBy: string | null };

export type LiveApi = {
  stage: LiveStage | null;
  online: boolean;
  values: Record<string, string>;
  meta: (productId: string) => Meta;
  setValue: (productId: string, text: string) => void;
  /** Save now (e.g. on Next / Done). */
  commit: () => void;
  setFocus: (productId: string | null) => void;
  claim: (productId: string | null) => void;
  /** Other people counting right now. */
  activeNames: string[];
};

export const LiveContext = createContext<LiveApi | null>(null);

export function useLive(): LiveApi {
  const api = useContext(LiveContext);
  if (!api) throw new Error("useLive must be used inside <LiveProvider>");
  return api;
}

function deviceId(): string {
  try {
    let id = localStorage.getItem("kgc:device");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("kgc:device", id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

const byProduct = (rows: LiveRow[]) =>
  Object.fromEntries(rows.map((r) => [r.productId, r]));
const display = (row: LiveRow | undefined) =>
  row?.quantity === null || row?.quantity === undefined
    ? ""
    : String(row.quantity);

export function LiveProvider({
  sectionId,
  sectionSlug,
  me,
  businessDate,
  shift,
  stage,
  initial,
  pageEntry,
  children,
}: {
  sectionId: string;
  sectionSlug: string;
  /** The signed-in person's name (shown on their counts). */
  me: string;
  businessDate: string;
  /** Morning or evening shift closing. */
  shift: CountShift;
  /** The stage being counted on this page, or null when only watching for changes. */
  stage: LiveStage | null;
  initial: LiveSnapshot;
  /** Entry state the page was rendered with; a different one on the server triggers a refresh. */
  pageEntry: { status: string; version: string } | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, LiveRow>>(() =>
    byProduct(initial.rows),
  );
  const [local, setLocalState] = useState<Record<string, string>>({});
  const [online, setOnline] = useState(true);
  const [activeNames, setActiveNames] = useState<string[]>([]);
  const [skew, setSkew] = useState(() => Date.parse(initial.now) - Date.now());

  const localRef = useRef<Record<string, string>>({});
  const rowsRef = useRef(rows);
  const dirty = useRef(new Set<string>());
  const sentAt = useRef(new Map<string, number>());
  const focus = useRef<string | null>(null);
  const claimRef = useRef<string | null>(null);
  const pendingClaim = useRef<string | null | undefined>(undefined);
  const nameRef = useRef(me);
  const device = useRef<string>("");
  const inFlight = useRef(false);
  const again = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const recent = useRef(new Map<string, number>());
  const refreshedFor = useRef<string | null>(null);
  const storageKey = `kgc:live:${sectionSlug}:${businessDate}:${shift}:${stage}`;
  const pageEntryRef = useRef(pageEntry);
  useEffect(() => {
    pageEntryRef.current = pageEntry;
  }, [pageEntry]);

  const setLocal = useCallback(
    (update: (prev: Record<string, string>) => Record<string, string>) => {
      localRef.current = update(localRef.current);
      setLocalState(localRef.current);
    },
    [],
  );

  // Unsaved input survives reloads and lost connections.
  const persist = useCallback(() => {
    if (!stage) return;
    try {
      const pending = Object.fromEntries(
        [...dirty.current].map((id) => [id, localRef.current[id] ?? ""]),
      );
      if (Object.keys(pending).length)
        localStorage.setItem(storageKey, JSON.stringify(pending));
      else localStorage.removeItem(storageKey);
    } catch {}
  }, [stage, storageKey]);

  const flushRef = useRef<() => Promise<void>>(async () => {});
  const flush = useCallback(async () => {
    if (!stage || !device.current) return;
    clearTimeout(saveTimer.current);
    if (inFlight.current) {
      again.current = true;
      return;
    }
    const sent = new Map<string, string>();
    const changes: { productId: string; quantity: string | null }[] = [];
    for (const id of dirty.current) {
      const text = (localRef.current[id] ?? "").trim();
      if (text === "") {
        changes.push({ productId: id, quantity: null });
      } else {
        const p = parseQuantity(text);
        if (!p.ok) continue; // incomplete ("10+") — sent once finished
        changes.push({ productId: id, quantity: String(p.value) });
      }
      sent.set(id, localRef.current[id] ?? "");
    }
    const claim = pendingClaim.current;
    if (changes.length === 0 && claim === undefined) return;

    inFlight.current = true;
    pendingClaim.current = undefined;
    try {
      const res = await fetch("/api/staff/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessDate,
          shift,
          stage,
          sectionId,
          device: device.current,
          changes,
          claim,
        }),
      });
      if (res.status === 401) {
        // A route handler that clears the cookie: needs a full navigation.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = "/api/auth/signed-out";
        return;
      }
      if (res.status === 409 || res.status === 403) {
        // Day rolled over, or no longer allocated here: let the page decide.
        router.refresh();
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const { conflict } = (await res.json()) as { conflict: LiveRow | null };
      if (conflict) {
        // Someone else is counting this product: show it now, not on the next poll.
        setRows((prev) => {
          const next = { ...prev, [conflict.productId]: conflict };
          rowsRef.current = next;
          return next;
        });
      }
      const done = performance.now();
      for (const c of changes) {
        if (localRef.current[c.productId] === sent.get(c.productId))
          dirty.current.delete(c.productId);
        sentAt.current.set(c.productId, done);
      }
      // Show our own counts with our name straight away.
      setRows((prev) => {
        const next = { ...prev };
        for (const c of changes) {
          const old = prev[c.productId];
          next[c.productId] = {
            productId: c.productId,
            quantity: c.quantity === null ? null : Number(c.quantity),
            countedBy: c.quantity === null ? null : nameRef.current || null,
            claimedBy: old?.claimedBy ?? null,
            claimDevice: old?.claimDevice ?? null,
            claimedUntil: old?.claimedUntil ?? null,
            updatedAt: old?.updatedAt ?? "",
          };
        }
        rowsRef.current = next;
        return next;
      });
      setOnline(true);
    } catch {
      if (claim !== undefined && pendingClaim.current === undefined)
        pendingClaim.current = claim;
      setOnline(false);
      saveTimer.current = setTimeout(() => void flushRef.current(), 4000);
    } finally {
      inFlight.current = false;
      persist();
      if (again.current) {
        again.current = false;
        void flushRef.current();
      }
    }
  }, [stage, businessDate, shift, sectionId, router, persist]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const checkEntry = useCallback(
    (entry: LiveEntry | null) => {
      const pageEntry = pageEntryRef.current;
      const server = entry
        ? `${entry.status}|${entry.version}|${entry.closed}`
        : "none";
      const page = pageEntry
        ? `${pageEntry.status}|${pageEntry.version}`
        : "none";
      if (entry && pageEntry && entry.version === pageEntry.version) return;
      if (!entry && !pageEntry) return;
      if (refreshedFor.current === server) return;
      refreshedFor.current = server;
      if (page !== server) {
        const by = entry?.status === "COMPLETED" ? entry.closingBy : entry?.openingBy;
        if (!pageEntry && entry && by !== nameRef.current) {
          // Opening is optional: the first submission of the day may be the closing.
          toast.info(
            `${entry.status === "COMPLETED" ? "Closing" : "Opening"} stock was submitted${by ? ` by ${by}` : ""}.`,
          );
        } else if (
          pageEntry?.status === "OPENING_COMPLETED" &&
          entry?.status === "COMPLETED" &&
          entry.closingBy !== nameRef.current
        ) {
          toast.info(
            `Closing stock was submitted${entry.closingBy ? ` by ${entry.closingBy}` : ""}.`,
          );
        }
        router.refresh();
      }
    },
    [router],
  );

  const applySnapshot = useCallback(
    (snap: LiveSnapshot, startedAt: number) => {
      setSkew(Date.parse(snap.now) - Date.now());
      const now = Date.now();
      if (snap.rows.length) {
        const prev = rowsRef.current;
        const next = { ...prev };
        let changed = false;
        for (const row of snap.rows) {
          const old = prev[row.productId];
          if (old && old.updatedAt && old.updatedAt >= row.updatedAt) continue;
          if (
            old &&
            old.quantity === row.quantity &&
            old.countedBy === row.countedBy &&
            old.claimDevice === row.claimDevice &&
            old.claimedUntil === row.claimedUntil
          ) {
            next[row.productId] = row;
            continue;
          }
          next[row.productId] = row;
          changed = true;
          if (
            row.countedBy &&
            row.countedBy !== nameRef.current &&
            old?.quantity !== row.quantity
          )
            recent.current.set(row.countedBy, now);
        }
        rowsRef.current = next;
        if (changed) setRows(next);
        // Remote values replace local text only where this device is not editing.
        const drop = snap.rows
          .map((r) => r.productId)
          .filter(
            (id) =>
              id in localRef.current &&
              !dirty.current.has(id) &&
              focus.current !== id &&
              (sentAt.current.get(id) ?? 0) < startedAt,
          );
        if (drop.length) {
          setLocal((l) => {
            const n = { ...l };
            for (const id of drop) delete n[id];
            return n;
          });
        }
      }

      const names = new Set<string>();
      const serverNow = Date.parse(snap.now);
      for (const r of Object.values(rowsRef.current)) {
        if (
          r.claimedBy &&
          r.claimDevice !== device.current &&
          r.claimedUntil &&
          Date.parse(r.claimedUntil) > serverNow
        )
          names.add(r.claimedBy);
      }
      for (const [name, at] of recent.current) {
        if (now - at < RECENT_MS) names.add(name);
        else recent.current.delete(name);
      }
      names.delete(nameRef.current);
      const list = [...names].sort();
      setActiveNames((old) => (old.join("|") === list.join("|") ? old : list));

      checkEntry(snap.entry);
    },
    [setLocal, checkEntry],
  );

  // Device id + restore unsaved input from a previous visit.
  useEffect(() => {
    device.current = deviceId();
    if (!stage) return;
    try {
      const saved = JSON.parse(
        localStorage.getItem(storageKey) ?? "null",
      ) as Record<string, string> | null;
      if (saved && typeof saved === "object") {
        for (const id of Object.keys(saved)) dirty.current.add(id);
        setLocal((l) => ({ ...saved, ...l }));
        void flush();
      }
    } catch {}
  }, [stage, storageKey, setLocal, flush]);

  // Polling: only while the page is visible; immediately on return.
  useEffect(() => {
    let cursor = initial.now;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let stopped = false;

    async function tick() {
      clearTimeout(timer);
      if (stopped || document.hidden) return;
      controller?.abort();
      controller = new AbortController();
      const startedAt = performance.now();
      const since = new Date(Date.parse(cursor) - OVERLAP_MS).toISOString();
      try {
        const res = await fetch(
          `/api/staff/live?section=${sectionId}&date=${businessDate}&shift=${shift}${stage ? `&stage=${stage}` : ""}&since=${encodeURIComponent(since)}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (res.status === 401 || res.status === 403) {
          // Signed out or no longer allocated here: the page redirects as needed.
          router.refresh();
          return;
        }
        const data = (await res.json()) as LiveSnapshot | { rollover: true };
        if ("rollover" in data) {
          router.refresh();
          return;
        }
        cursor = data.now;
        applySnapshot(data, startedAt);
        setOnline(true);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setOnline(false);
      }
      if (!stopped)
        timer = setTimeout(tick, stage ? POLL_ACTIVE_MS : POLL_IDLE_MS);
    }

    const onVisible = () => {
      if (!document.hidden) {
        void tick();
        void flush();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    timer = setTimeout(tick, stage ? POLL_ACTIVE_MS : POLL_IDLE_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [businessDate, shift, sectionId, stage, initial.now, router, applySnapshot, flush]);

  // Keep the current claim alive; release it when leaving.
  useEffect(() => {
    if (!stage) return;
    const beat = setInterval(() => {
      if (claimRef.current && !document.hidden) {
        pendingClaim.current = claimRef.current;
        void flush();
      }
    }, CLAIM_HEARTBEAT_MS);
    const release = () => {
      if (!claimRef.current || !device.current) return;
      claimRef.current = null;
      fetch("/api/staff/live", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessDate,
          shift,
          stage,
          sectionId,
          device: device.current,
          changes: [],
          claim: null,
        }),
      }).catch(() => {});
    };
    window.addEventListener("pagehide", release);
    return () => {
      clearInterval(beat);
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [stage, businessDate, shift, sectionId, flush]);

  const values = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [id, row] of Object.entries(rows)) out[id] = display(row);
    return Object.assign(out, local);
  }, [rows, local]);

  const setValue = useCallback(
    (productId: string, text: string) => {
      dirty.current.add(productId);
      setLocal((l) => ({ ...l, [productId]: text }));
      persist();
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => void flush(), SAVE_DEBOUNCE_MS);
    },
    [setLocal, persist, flush],
  );
  const commit = useCallback(() => void flush(), [flush]);
  const setFocus = useCallback((productId: string | null) => {
    focus.current = productId;
  }, []);
  const claim = useCallback(
    (productId: string | null) => {
      if (claimRef.current === productId) return;
      claimRef.current = productId;
      pendingClaim.current = productId;
      void flush();
    },
    [flush],
  );

  const api = useMemo<LiveApi>(
    () => ({
      stage,
      online,
      values,
      activeNames,
      meta: (productId) => {
        const r = rows[productId];
        const claimLive =
          r?.claimedUntil && Date.parse(r.claimedUntil) > Date.now() + skew;
        return {
          countedBy:
            r?.quantity !== null && r?.quantity !== undefined
              ? r.countedBy
              : null,
          claimedBy:
            claimLive && r.claimDevice !== device.current
              ? (r.claimedBy ?? "Someone")
              : null,
        };
      },
      setValue,
      commit,
      setFocus,
      claim,
    }),
    [
      stage,
      online,
      values,
      activeNames,
      rows,
      skew,
      setValue,
      commit,
      setFocus,
      claim,
    ],
  );

  return <LiveContext.Provider value={api}>{children}</LiveContext.Provider>;
}

/** "n of N counted" for the stage being counted, updated live. */
export function LiveCounted({ total }: { total: number }) {
  const { values } = useLive();
  const counted = Object.values(values).filter((v) => v.trim() !== "").length;
  return (
    <>
      {Math.min(counted, total)} of {total} counted
    </>
  );
}

/** Who else is counting right now, and whether this device is offline. */
export function LivePeople() {
  const { activeNames, online, stage } = useLive();
  if (!stage) return null;
  if (!online) {
    return (
      <p className="mt-3 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
        <CloudOff className="size-4 shrink-0" /> Offline — counts are kept on
        this phone and will sync when you are back online.
      </p>
    );
  }
  return (
    <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
      <span className="relative flex size-2.5 shrink-0">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-success/60" />
        <span className="relative inline-flex size-2.5 rounded-full bg-success" />
      </span>
      {activeNames.length ? (
        <span className="min-w-0">
          <Users className="mr-1 inline size-4 align-[-3px]" />
          Counting now:{" "}
          <span className="font-medium text-foreground">
            {activeNames.join(", ")}
          </span>
        </span>
      ) : (
        "Live — counts from other phones appear here automatically."
      )}
    </p>
  );
}
