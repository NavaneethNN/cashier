import { TriangleAlert } from "lucide-react";

/** Shown where the customer ordering app's address is needed (QR codes, the webhook) but isn't set. */
export function GuestUrlNote() {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm" data-testid="guest-url-missing">
      <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
      <p>
        The customer ordering site&apos;s address isn&apos;t set, so QR codes can&apos;t be made yet. Set <code>GUEST_APP_URL</code> for this app and deploy it
        again.
      </p>
    </div>
  );
}
