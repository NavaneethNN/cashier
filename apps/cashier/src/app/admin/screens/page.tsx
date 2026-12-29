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
import { isTestMode } from "@kg/core/test-mode";
import { makeTestPass } from "@kg/qr/test-pass";
import { buttonVariants } from "@kg/ui/button";
import { ExternalLink } from "lucide-react";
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
  const [screens, shows, previous, sections, origin, mode] = await Promise.all([
    getQrScreens(),
    setting.useShows ? getQrShows([date]) : [],
    setting.useShows ? getQrShows([addDays(date, -1)]) : [],
    getSections(),
    guestOrigin(),
    isTestMode(),
  ]);
  const codes: Record<string, string> =
    origin === null ? {} : Object.fromEntries(await Promise.all(screens.map(async (s) => [s.id, await qrSvg(origin + guestPath(s.token))] as const)));
  // Guests can't order while test mode is on; staff who test open the page with a pass instead.
  const pass = origin !== null && mode && can(session.access, "test_mode") ? makeTestPass() : null;
  return (
    <PermitProvider access={session.access} area="qr_screens">
      {origin === null && <GuestUrlNote />}
      {pass && (
        <section className="rounded-2xl border border-warning/50 bg-warning/10 p-4 text-sm" data-testid="qr-test-links">
          <p className="font-medium">Test mode is on: guests can&apos;t order, and these links place test orders. They work for 12 hours.</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {screens
              .filter((s) => s.isActive)
              .map((s) => (
                <li key={s.id}>
                  <a
                    href={`${origin}${guestPath(s.token)}?test=${pass}`}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonVariants({ variant: "outline", size: "lg" })}
                  >
                    <ExternalLink /> Order in {s.name}
                  </a>
                </li>
              ))}
          </ul>
        </section>
      )}
      <ScreensManager
        screens={screens}
        codes={codes}
        useShows={setting.useShows}
        shows={shows}
        previousCount={previous.filter((s) => !s.isCancelled).length}
        sections={sections.filter((s) => s.isActive && !setting.noDeliveries.includes(s.id)).map((s) => ({ id: s.id, name: s.name }))}
        date={date}
        today={today}
      />
    </PermitProvider>
  );
}
