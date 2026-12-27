import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { FormSkeleton } from "@/components/skeletons";
import { GuestUrlNote } from "@/components/qr/guest-url-note";
import { QrOffNote } from "@/components/qr/qr-off-note";
import { requireSuper } from "@/lib/auth/dal";
import { getQrSetting } from "@kg/qr/qr-setting";
import { formatDateTime, getBusinessDate } from "@kg/core/dates";
import { getPaymentSetup } from "@kg/qr/payment-keys";
import { guestOrigin, WEBHOOK_PATH } from "@/lib/qr/guest-url";
import { OnlinePaymentsSwitch, RazorpayKeysForm, RemoveKeysButton, SettlementCheck } from "./payments-forms";

export const metadata: Metadata = { title: "Payments" };

export default function PaymentsPage() {
  return (
    <>
      <PageHeader title="Payments" description="Online payment for QR orders. Super admins only." />
      <Suspense fallback={<FormSkeleton />}>
        <Payments />
      </Suspense>
    </>
  );
}

async function Payments() {
  await requireSuper();
  const [setting, setup, origin] = await Promise.all([getQrSetting(), getPaymentSetup(), guestOrigin()]);
  if (!setting.enabled) return <QrOffNote canOpenSettings />;
  return (
    <div className="max-w-xl space-y-4">
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="razorpay-setup">
        <div>
          <h2 className="font-semibold">Razorpay account</h2>
          <p className="text-sm text-muted-foreground">
            Guests pay with UPI or card through Razorpay Checkout. The money goes to this Razorpay account; the app never sees card details.
          </p>
        </div>
        {setup ? (
          <div className="rounded-xl border p-3 text-sm" data-testid="razorpay-saved">
            <p className="font-medium">
              {setup.keyId} · {setup.mode === "live" ? "Live keys" : "Test keys (no real money)"}
            </p>
            <p className="text-muted-foreground">
              Saved {formatDateTime(setup.updatedAt)}
              {setup.byName ? ` by ${setup.byName}` : ""}.
            </p>
            {!setup.readable && <p className="mt-1 text-destructive">The saved secret can&apos;t be read any more. Enter the keys again.</p>}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No Razorpay account yet.</p>
        )}
        <RazorpayKeysForm hasKeys={setup !== null} />
        <div className="space-y-1 rounded-xl bg-muted/50 p-3 text-sm">
          <p className="font-medium">Webhook</p>
          <p className="text-muted-foreground">
            In Razorpay → Settings → Webhooks, add this address with the same webhook secret, and tick payment.captured and order.paid. It makes the order even if the guest closes the page right after paying.
          </p>
          {origin === null ? (
            <GuestUrlNote />
          ) : (
            <code className="block break-all rounded bg-background px-2 py-1 text-xs" data-testid="razorpay-webhook-url">
              {origin + WEBHOOK_PATH}
            </code>
          )}
        </div>
        {setup && <RemoveKeysButton />}
      </section>

      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <OnlinePaymentsSwitch on={setting.onlinePayments} canTurnOn={setup?.readable ?? false} counterPayments={setting.counterPayments} />
      </section>

      {setup && (
        <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="settlement-check">
          <div>
            <h2 className="font-semibold">Check a settlement</h2>
            <p className="text-sm text-muted-foreground">
              Pick a day and choose Razorpay&apos;s settlement report (Reports → Settlements → CSV). The app matches it with that day&apos;s online payments. Nothing is saved.
            </p>
          </div>
          <SettlementCheck today={getBusinessDate()} />
        </section>
      )}
    </div>
  );
}
