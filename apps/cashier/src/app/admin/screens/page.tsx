import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PermitProvider } from "@/components/permit";
import { GuestUrlNote } from "@/components/qr/guest-url-note";
import { QrOffNote } from "@/components/qr/qr-off-note";
import { TableSkeleton } from "@/components/skeletons";
import { requirePermission } from "@/lib/auth/dal";
import { getQrScreens, getQrShows } from "@/lib/data/qr";
import { getQrSetting } from "@kg/qr/qr-setting";
import { getSections } from "@/lib/data/sections";
import { addDays, getBusinessDate } from "@kg/core/dates";
import { can } from "@/lib/permissions";
import { guestOrigin, guestPath, qrSvg } from "@/lib/qr/guest-url";
import { parseDate } from "@/lib/search-params";
import { ScreensManager } from "./screens-manager";

export const metadata: Metadata = { title: "Screens" };

export default function ScreensPage({ searchParams }: PageProps<"/admin/screens">) {
  return (
    <>
      <PageHeader title="Screens" description="Each screen's QR code, its seats, and the section its orders go to." />
      <Suspense fallback={<TableSkeleton rows={6} columns={4} />}>
        <Screens searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Screens({ searchParams }: Pick<PageProps<"/admin/screens">, "searchParams">) {
  const session = await requirePermission("qr_screens");
  const setting = await getQrSetting();
  if (!setting.enabled) return <QrOffNote canOpenSettings={can(session.access, "settings", "EDIT")} />;
  const today = getBusinessDate();
  const date = parseDate((await searchParams).date, today);
  const [screens, shows, previous, sections, origin] = await Promise.all([
    getQrScreens(),
    setting.useShows ? getQrShows([date]) : [],
    setting.useShows ? getQrShows([addDays(date, -1)]) : [],
    getSections(),
    guestOrigin(),
  ]);
  const codes: Record<string, string> = origin === null ? {} : Object.fromEntries(await Promise.all(screens.map(async (s) => [s.id, await qrSvg(origin + guestPath(s.token))] as const)));
  return (
    <PermitProvider access={session.access} area="qr_screens">
      {origin === null && <GuestUrlNote />}
      <ScreensManager
        screens={screens}
        codes={codes}
        useShows={setting.useShows}
        shows={shows}
        previousCount={previous.filter((s) => !s.isCancelled).length}
        sections={sections.filter((s) => s.isActive).map((s) => ({ id: s.id, name: s.name }))}
        date={date}
        today={today}
      />
    </PermitProvider>
  );
}
