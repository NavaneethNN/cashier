import type { Session } from "@/lib/auth/dal";
import { orderSections, qrCaps } from "@/lib/auth/qr";
import { formatTime } from "@kg/core/dates";
import { batchAlertKey, batchPickups, boardBatches, isReady, isWaiting, keyOf } from "@/lib/qr/attention";
import { groupKot, staffKot } from "@/lib/qr/batch-kot";
import { forFloor } from "@/lib/qr/order-view";
import { NO_SECTION_TODAY, sectionChoice } from "@/lib/qr/section-choice";
import { NO_SECTION, ticketJobs } from "@/lib/qr/ticket";
import { printedWindows, recentRuns } from "@kg/qr/batch-store";
import { batchOf, currentWindow, isRunning, runEnd } from "@kg/qr/batches";
import { getOpenOrders, sectionNames } from "@kg/qr/orders";
import type { QrSetting } from "@kg/qr/settings";
import { QrAlertsButton } from "./alerts-button";
import { BatchModeBar, BatchModeButton, type ModeOn } from "./batch-mode";
import { BatchPanels, type BatchView } from "./batch-panels";
import { OrderSound } from "./order-sound";
import { OrdersColumns } from "./orders-columns";
import { PauseOrdering } from "./pause-ordering";
import { SectionTabs } from "./section-tabs";
import { QrStaffFrame } from "./staff-frame";
import { PrintersButton, TicketTools } from "./ticket-tools";

/**
 * The staff Orders screen, after Srimurugan's cafe terminal: the open orders of the section picked
 * (the person's own today to start with) in two steps, New and Preparing, oldest first. Floor staff
 * get only the section they are in today, and the browser gets only what the screen shows. With Read
 * only on Orders it just shows them; with Edit it has the buttons, rings, prints tickets and can
 * pause ordering. In Interval Mode or timer mode (./batch-panels.tsx) the section's new orders are
 * shown in groups above the two steps instead, and neither ring nor print one by one.
 */
export async function OrdersBoard({ session, setting, back }: { session: Session; setting: QrSetting; back: string }) {
  const caps = qrCaps(session);
  const [allOpen, names, { sections, section, all }, { runs, now }] = await Promise.all([
    getOpenOrders(),
    sectionNames(),
    sectionChoice(session),
    recentRuns(),
  ]);
  const noSection = !all && section === null;
  const open = noSection ? [] : allOpen.map(forFloor);
  const printed = await printedWindows(runs.map((r) => r.id));
  const { batches, rest: cards } = boardBatches(open, section, setting, noSection ? null : { runs, now, printed });
  const waiting = cards.filter(isWaiting);
  const ready = [...cards.filter((c) => isReady(c, setting)), ...batchPickups(batches, setting)];
  const nameOf = (id: string) => names[id] ?? "Section";

  // Interval Mode and timer mode: the groups, and the modes on now (one section, or each for the office).
  const views: BatchView[] = batches.map((b) => {
    const meta = { mode: b.window.mode, section: nameOf(b.sectionId), from: formatTime(b.window.from), to: formatTime(b.window.to) };
    const fresh = b.cards.filter(isWaiting);
    const inKot = fresh.length > 0 && b.state !== "collecting" ? fresh : b.cards;
    return {
      key: b.key,
      runId: b.window.runId,
      windowNo: b.window.no,
      sectionId: b.sectionId,
      sectionName: nameOf(b.sectionId),
      mode: b.window.mode,
      from: meta.from,
      to: meta.to,
      state: b.state,
      printed: b.printed,
      cards: b.cards,
      preview: { staff: staffKot(inKot, meta, names), group: groupKot(inKot, meta) },
    };
  });
  const shownSections = noSection ? [] : section !== null ? [section] : sections.map((s) => s.id);
  const modes: ModeOn[] = runs
    .filter((r) => shownSections.includes(r.sectionId) && isRunning(r, now))
    .map((r) => {
      const w = currentWindow(r, now)!;
      return {
        sectionId: r.sectionId,
        sectionName: nameOf(r.sectionId),
        mode: r.mode,
        minutes: r.minutes,
        endsAt: formatTime(runEnd(r)),
        groupEnds: formatTime(w.to),
        msToGroupEnd: w.to.getTime() - now.getTime(),
        collecting: views.find((v) => v.runId === r.id && v.windowNo === w.no)?.cards.length ?? 0,
      };
    });
  const grouped = new Set(views.flatMap((v) => v.cards.map((c) => c.order.id)));
  const canMode = caps.changes && section !== null && !modes.some((m) => m.sectionId === section);
  // A ticket of a section in a group prints with the group's KOTs; one with no section, with the group its card is in.
  const batchedJob = (orderId: string, createdAt: number, sectionKey: string) =>
    sectionKey !== NO_SECTION ? batchOf(runs, sectionKey, new Date(createdAt), now) !== null : section !== null && grouped.has(orderId);
  const pause = setting.guestsCanOrder && <PauseOrdering paused={setting.paused} note={setting.pauseNote} canPause={caps.changes} />;
  const body = (
    <>
      {setting.paused && pause}
      <SectionTabs sections={sections} section={section} all={all} />
      {modes.map((m) => (
        <BatchModeBar key={`${m.sectionId}:${m.groupEnds}`} on={m} canChange={caps.changes} showSection={section === null} />
      ))}
      <BatchPanels batches={views} caps={caps} sections={names} showSection={section === null} />
      {noSection && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900" data-testid="qr-no-section">
          {(await orderSections(session))?.length ? "Your section has no QR orders." : NO_SECTION_TODAY}
        </p>
      )}
      {!caps.changes && (
        <p className="text-sm text-muted-foreground" data-testid="qr-view-only">
          You can view orders. Your role doesn&apos;t change them.
        </p>
      )}
      <OrdersColumns key={section ?? "all"} cards={cards} caps={caps} sections={names} />
    </>
  );
  const name = session.passwordLogin ? session.username : session.fullName;
  if (!caps.changes) {
    return (
      <QrStaffFrame back={back} name={name} live>
        {body}
      </QrStaffFrame>
    );
  }
  return (
    <TicketTools
      jobs={ticketJobs(open, section, names, setting.hideGuest).map((j) => (batchedJob(j.orderId, j.createdAt, j.sectionKey) ? { ...j, batched: true } : j))}
      sections={sections}
    >
      <QrStaffFrame
        back={back}
        name={name}
        live
        tools={
          <>
            <PrintersButton />
            {canMode && section !== null && <BatchModeButton sectionId={section} sectionName={nameOf(section)} />}
            <OrderSound waiting={waiting.map(keyOf)} ready={[...ready.map(keyOf), ...batches.filter((b) => b.state === "ready").map(batchAlertKey)]} />
            <QrAlertsButton />
            {!setting.paused && pause}
          </>
        }
      >
        {body}
      </QrStaffFrame>
    </TicketTools>
  );
}
