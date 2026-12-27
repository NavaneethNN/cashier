import type { Metadata } from "next";
import { after } from "next/server";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { FormSkeleton } from "@/components/skeletons";
import { GuestUrlNote } from "@/components/qr/guest-url-note";
import { QrOffNote } from "@/components/qr/qr-off-note";
import { requireSuper } from "@/lib/auth/dal";
import { getQrSetting } from "@kg/qr/qr-setting";
import { formatDateTime, getBusinessDate } from "@kg/core/dates";
import { formatRupees } from "@kg/core/cash";
import { getPaymentSetup } from "@kg/qr/payment-keys";
import { type ExtraPaymentView, getExtraPayments, paymentUpkeep } from "@kg/qr/payment-safety";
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
  const [setting, setup, origin, extra] = await Promise.all([getQrSetting(), getPaymentSetup(), guestOrigin(), getExtraPayments()]);
  if (!setting.enabled) return <QrOffNote canOpenSettings />;
  after(paymentUpkeep);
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
        <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="payment-safety">
          <div>
            <h2 className="font-semibold">Payment checks</h2>
            <p className="text-sm text-muted-foreground">
              While a QR order screen is open, the app asks Razorpay about unfinished payments from the last 2 hours and makes the order of any that went through. A guest charged twice for one order gets the second payment back by itself.
            </p>
          </div>
          {extra.length === 0 ? (
            <p className="text-sm">No guest has been charged twice.</p>
          ) : (
            <ul className="divide-y text-sm">
              {extra.map((x) => (
                <li key={x.razorpayPaymentId} className="py-2">
                  <p className="flex justify-between gap-2">
                    <span>
                      {x.orderNumber === null ? "Second payment" : `Second payment for #${x.orderNumber}`} · {formatDateTime(x.createdAt)}
                    </span>
                    <span className="tabular-nums">{formatRupees(x.amountPaise)}</span>
                  </p>
                  <p className={x.status === "failed" ? "text-destructive" : "text-muted-foreground"}>{extraText(x)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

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

function extraText(x: ExtraPaymentView): string {
  if (x.status === "refunded") return `Refunded. ${x.razorpayPaymentId}`;
  if (x.status === "refunding") return `Being refunded. ${x.razorpayPaymentId}`;
  return `The refund didn't go through: ${x.error ?? "unknown reason"} It is tried again every 10 minutes, or refund ${x.razorpayPaymentId} in Razorpay.`;
}
