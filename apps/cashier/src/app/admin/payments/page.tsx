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
import { getOpenCheckouts, getUnsettledPayments, paymentUpkeep } from "@kg/qr/payment-safety";
import { guestOrigin, WEBHOOK_PATH } from "@/lib/qr/guest-url";
import { OnlinePaymentsSwitch, RazorpayKeysForm, RemoveKeysButton, SettlementCheck, WebhookForm } from "./payments-forms";
import { Badge } from "@kg/ui/badge";
import { RefundsDue } from "@/components/qr/refunds-due";
import { getRefundsDue, getRefundsGiven } from "@kg/qr/refunds";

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
  const [setting, setup, origin, unsettled, checkouts, due, given] = await Promise.all([
    getQrSetting(),
    getPaymentSetup(),
    guestOrigin(),
    getUnsettledPayments(),
    getOpenCheckouts(),
    getRefundsDue(),
    getRefundsGiven(),
  ]);
  if (!setting.enabled) return <QrOffNote canOpenSettings />;
  after(paymentUpkeep);
  return (
    <div className="max-w-xl space-y-4">
      <RefundsDue due={due} given={given} canGive />
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="razorpay-setup">
        <div>
          <h2 className="font-semibold">Razorpay account</h2>
          <p className="text-sm text-muted-foreground">
            Guests pay with UPI or card through Razorpay Checkout, before the order is placed. The money goes to this Razorpay account; the app never sees card
            details and never sends money back.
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
            {setup.mode === "test" && (
              <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 font-medium text-amber-900" data-testid="razorpay-test-keys-warning">
                Test payments are allowed for now: guests can order, but no real money is taken, so anyone can order without paying. Save your live keys
                (rzp_live_…) before you open to guests; test payments then stop by themselves.
              </p>
            )}
            {!setup.readable && (
              <p className="mt-1 text-destructive" data-testid="razorpay-keys-unreadable">
                This server can&apos;t read the saved secret: its QR_SECRET_KEY isn&apos;t the one the keys were saved with. If guests can still order on the
                live site, don&apos;t enter the keys again here, because that would stop the live site. Otherwise enter them again.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No Razorpay account yet.</p>
        )}
        <RazorpayKeysForm hasKeys={setup !== null} />
        {setup && <RemoveKeysButton />}
      </section>

      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <OnlinePaymentsSwitch on={setting.onlinePayments} canTurnOn={setup?.readable ?? false} />
      </section>

      {setup && (
        <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="razorpay-webhook">
          <div>
            <h2 className="flex items-center gap-2 font-semibold">
              Webhook <Badge variant={setup.webhook ? "default" : "secondary"}>{setup.webhook ? "On" : "Optional"}</Badge>
            </h2>
            <p className="text-sm text-muted-foreground">
              With it, Razorpay tells the app about a payment within seconds, even if the guest closes the page right after paying. The app still looks each
              payment up at Razorpay before it makes an order.
            </p>
          </div>
          {!setup.webhook && (
            <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900" data-testid="razorpay-webhook-warning">
              Not set up. If a guest&apos;s phone loses its connection right after paying, the app may find the payment too late to make the order, and the
              guest must get cash back.
            </p>
          )}
          <WebhookForm on={setup.webhook} />
          <div className="space-y-1 rounded-xl bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">
              In Razorpay → Settings → Webhooks, add this address with the same secret, and tick payment.captured and order.paid.
            </p>
            {origin === null ? (
              <GuestUrlNote />
            ) : (
              <code className="block break-all rounded bg-background px-2 py-1 text-xs" data-testid="razorpay-webhook-url">
                {origin + WEBHOOK_PATH}
              </code>
            )}
          </div>
        </section>
      )}

      {setup && (
        <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="payment-safety">
          <div>
            <h2 className="font-semibold">Payment checks</h2>
            <p className="text-sm text-muted-foreground">
              The app asks Razorpay about unfinished payments of the last 3 days: while people use it, and on a schedule. One paid in the last 15 minutes gets
              its order. One found later, or a second payment for the same order, is listed above as cash to give back.
            </p>
          </div>
          <p className="text-sm" data-testid="payment-checks-state">
            {checkouts.count === 0 ? "No unfinished payments." : `${checkouts.count} started but not paid, as far as Razorpay says.`}
            {checkouts.checkedAt && ` Last asked ${formatDateTime(checkouts.checkedAt)}.`}
          </p>
          {unsettled.length > 0 && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm" data-testid="payments-unsettled">
              <p className="font-medium text-destructive">Paid, but without an order yet. The app keeps trying; if one stays here, look it up in Razorpay.</p>
              <ul className="mt-1 divide-y divide-destructive/20">
                {unsettled.map((x) => (
                  <li key={x.id} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                    <span className="min-w-0 break-all">
                      {[x.guestName, x.where, x.razorpayPaymentId].filter(Boolean).join(" · ")} · {formatDateTime(x.paidAt)}
                    </span>
                    <span className="tabular-nums">{formatRupees(x.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {setup && (
        <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="settlement-check">
          <div>
            <h2 className="font-semibold">Check a settlement</h2>
            <p className="text-sm text-muted-foreground">
              Pick a day and choose Razorpay&apos;s settlement report (Reports → Settlements → CSV). The app matches it with that day&apos;s online payments.
              Nothing is saved.
            </p>
          </div>
          <SettlementCheck today={getBusinessDate()} />
        </section>
      )}
    </div>
  );
}
