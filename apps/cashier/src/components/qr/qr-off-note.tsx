import Link from "next/link";
import { QrCode } from "lucide-react";

/** Shown on the QR pages while Admin → Settings → QR ordering is off. */
export function QrOffNote({ canOpenSettings }: { canOpenSettings: boolean }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border bg-card p-4 text-sm" data-testid="qr-off">
      <QrCode className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
      <p className="text-muted-foreground">
        QR ordering is off.{" "}
        {canOpenSettings ? (
          <>
            Turn it on in{" "}
            <Link href="/admin/settings?tab=qr" className="font-medium text-foreground underline underline-offset-2">
              Settings
            </Link>{" "}
            to set up the menu, screens and shows.
          </>
        ) : (
          "Someone with Edit on Settings can turn it on."
        )}
      </p>
    </div>
  );
}
