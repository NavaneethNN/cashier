import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { GuestUrlNote } from "@/components/qr/guest-url-note";
import { requirePermission } from "@/lib/auth/dal";
import { getQrScreen } from "@/lib/data/qr";
import { getQrSetting } from "@kg/qr/qr-setting";
import { guestOrigin, guestPath, qrSvg } from "@/lib/qr/guest-url";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Print screen QR code" };

/** A printable card with the screen's QR code, in black and white. */
export default function PrintScreenQrPage({ params }: PageProps<"/admin/screens/[id]/print">) {
  return (
    <Suspense fallback={null}>
      <PrintCard params={params} />
    </Suspense>
  );
}

async function PrintCard({ params }: Pick<PageProps<"/admin/screens/[id]/print">, "params">) {
  await requirePermission("qr_screens");
  const { id } = await params;
  const [screen, setting] = await Promise.all([/^[0-9a-f-]{36}$/i.test(id) ? getQrScreen(id) : null, getQrSetting()]);
  if (!screen || !screen.isActive || !setting.enabled) notFound();
  const origin = await guestOrigin();
  if (origin === null) return <GuestUrlNote />;
  const url = origin + guestPath(screen.token);
  const svg = await qrSvg(url);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 bg-white p-8 text-center text-black print:p-0">
      <p className="text-sm tracking-widest uppercase">KG Cinemas</p>
      <h1 className="text-3xl font-bold">{screen.name}</h1>
      <p className="text-lg">Scan to order snacks to your seat</p>
      <div className="w-72 [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={`QR code for ${screen.name}`} dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-xs break-all text-neutral-600">{url}</p>
      <PrintButton />
    </div>
  );
}
