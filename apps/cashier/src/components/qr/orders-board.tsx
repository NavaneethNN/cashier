import type { Session } from "@/lib/auth/dal";
import { orderSections, qrCaps } from "@/lib/auth/qr";
import { floorCards, isReady, isWaiting, keyOf } from "@/lib/qr/attention";
import { forFloor } from "@/lib/qr/order-view";
import { NO_SECTION_TODAY, sectionChoice } from "@/lib/qr/section-choice";
import { ticketJobs } from "@/lib/qr/ticket";
import { getOpenOrders, sectionNames } from "@kg/qr/orders";
import type { QrSetting } from "@kg/qr/settings";
import { QrAlertsButton } from "./alerts-button";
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
 * pause ordering.
 */
export async function OrdersBoard({ session, setting, back }: { session: Session; setting: QrSetting; back: string }) {
  const caps = qrCaps(session);
  const [allOpen, names, { sections, section, all }] = await Promise.all([getOpenOrders(), sectionNames(), sectionChoice(session)]);
  const noSection = !all && section === null;
  const open = noSection ? [] : allOpen.map(forFloor);
  const cards = floorCards(open, section, setting);
  const waiting = cards.filter(isWaiting);
  const ready = cards.filter((c) => isReady(c, setting));
  const pause = setting.guestsCanOrder && <PauseOrdering paused={setting.paused} note={setting.pauseNote} canPause={caps.changes} />;
  const body = (
    <>
      {setting.paused && pause}
      <SectionTabs sections={sections} section={section} all={all} />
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
    <TicketTools jobs={ticketJobs(open, section, names, setting.hideGuest)} sections={sections}>
      <QrStaffFrame
        back={back}
        name={name}
        live
        tools={
          <>
            <PrintersButton />
            <OrderSound waiting={waiting.map(keyOf)} ready={ready.map(keyOf)} />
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
