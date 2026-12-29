"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { checkSettlement, removeRazorpayKeys, saveRazorpayKeys, setOnlinePayments, setRazorpayWebhook } from "@/actions/qr-payments";
import { Field } from "@kg/ui/field";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";
import { Switch } from "@kg/ui/switch";
import { useAction } from "@/hooks/use-action";
import { toast } from "sonner";
import { formatRupees } from "@kg/core/cash";
import type { SettlementResult } from "@kg/qr/settlement";

export function RazorpayKeysForm({ hasKeys }: { hasKeys: boolean }) {
  const router = useRouter();
  const action = useAction(saveRazorpayKeys);
  const [open, setOpen] = useState(!hasKeys);
  const [form, setForm] = useState({ keyId: "", keySecret: "" });
  const e = action.fieldErrors;
  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)} data-testid="razorpay-change">
        Change keys
      </Button>
    );
  }
  return (
    <form
      className="grid gap-3"
      data-testid="razorpay-keys"
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (await action.run(form)) {
          setForm({ keyId: "", keySecret: "" });
          setOpen(false);
          router.refresh();
        }
      }}
    >
      <Field label="Key ID" hint="Razorpay → Account & Settings → API Keys" error={e.keyId}>
        <Input
          value={form.keyId}
          onChange={(ev) => setForm({ ...form, keyId: ev.target.value })}
          placeholder="rzp_live_…"
          autoComplete="off"
          data-testid="razorpay-key-id"
        />
      </Field>
      <Field label="Key secret" hint="Stored encrypted. It can't be shown again." error={e.keySecret}>
        <Input
          type="password"
          value={form.keySecret}
          onChange={(ev) => setForm({ ...form, keySecret: ev.target.value })}
          autoComplete="new-password"
          data-testid="razorpay-key-secret"
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={action.pending || !form.keyId || !form.keySecret} data-testid="razorpay-save">
          {action.pending && <Loader2 className="animate-spin" />} Check and save
        </Button>
        {hasKeys && (
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

/** The optional webhook: its secret, or turning it off. */
export function WebhookForm({ on }: { on: boolean }) {
  const router = useRouter();
  const action = useAction(setRazorpayWebhook);
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState("");
  if (!open) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="razorpay-webhook-set">
          {on ? "Change secret" : "Set up webhook"}
        </Button>
        {on && (
          <Button
            variant="ghost"
            size="sm"
            disabled={action.pending}
            onClick={async () => {
              if (await action.run({ secret: null })) router.refresh();
            }}
            data-testid="razorpay-webhook-off"
          >
            {action.pending && <Loader2 className="animate-spin" />} Turn off
          </Button>
        )}
      </div>
    );
  }
  return (
    <form
      className="grid gap-3"
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (await action.run({ secret })) {
          setSecret("");
          setOpen(false);
          router.refresh();
        }
      }}
    >
      <Field label="Webhook secret" hint="Make one up here, then enter the same one in Razorpay's webhook." error={action.fieldErrors.secret}>
        <Input type="password" value={secret} onChange={(ev) => setSecret(ev.target.value)} autoComplete="new-password" data-testid="razorpay-webhook-secret" />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={action.pending || !secret.trim()} data-testid="razorpay-webhook-save">
          {action.pending && <Loader2 className="animate-spin" />} Save
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setSecret("");
            setOpen(false);
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function RemoveKeysButton() {
  const router = useRouter();
  const action = useAction(removeRazorpayKeys);
  const [sure, setSure] = useState(false);
  return sure ? (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>Guests can&apos;t order without them, and a payment being made right now can&apos;t be confirmed. Remove the keys?</span>
      <Button
        variant="destructive"
        size="sm"
        disabled={action.pending}
        data-testid="razorpay-remove-confirm"
        onClick={async () => {
          if (await action.run()) router.refresh();
        }}
      >
        Remove
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setSure(false)}>
        Keep
      </Button>
    </div>
  ) : (
    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setSure(true)} data-testid="razorpay-remove">
      Remove keys
    </Button>
  );
}

export function OnlinePaymentsSwitch({ on, canTurnOn }: { on: boolean; canTurnOn: boolean }) {
  const router = useRouter();
  const action = useAction(setOnlinePayments);
  return (
    <label className="flex cursor-pointer items-start gap-3 has-[:disabled]:cursor-default">
      <Switch
        className="mt-1"
        checked={on}
        disabled={action.pending || (!on && !canTurnOn)}
        aria-label="Online payment"
        data-testid="qr-online-payments"
        onCheckedChange={async (enabled) => {
          if (await action.run({ enabled })) router.refresh();
        }}
      />
      <span className="min-w-0 text-sm">
        <span className="block font-medium">Online payment</span>
        <span className="block text-muted-foreground">
          {on
            ? "On: guests pay with UPI or card, and the order is placed once it is paid. Turning it off stops guests ordering."
            : canTurnOn
              ? "Off: guests can't order, as this is the only way to pay."
              : "Save the Razorpay keys above to turn this on."}
        </span>
      </span>
    </label>
  );
}

export function SettlementCheck({ today }: { today: string }) {
  const [pending, setPending] = useState(false);
  const [day, setDay] = useState(today);
  const [result, setResult] = useState<SettlementResult | null>(null);
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Business day">
          <Input type="date" value={day} max={today} onChange={(ev) => setDay(ev.target.value)} className="w-44" />
        </Field>
        <Input
          type="file"
          accept=".csv,text/csv"
          className="w-64"
          data-testid="settlement-file"
          disabled={pending}
          onChange={async (ev) => {
            const file = ev.target.files?.[0];
            ev.target.value = "";
            if (!file) return;
            setResult(null);
            setPending(true);
            const r = await checkSettlement({ csv: await file.text(), businessDate: day }).catch(() => null);
            setPending(false);
            if (r?.ok && r.data) setResult(r.data);
            else toast.error(r && !r.ok ? r.error : "Could not reach the server. Check your connection and try again.");
          }}
        />
      </div>
      {result && (
        <div className="space-y-2 rounded-xl border p-3 text-sm" data-testid="settlement-result">
          <p>
            <span className="font-medium">{result.matched} payments match</span> · {formatRupees(result.matchedPaise)} · Razorpay fees{" "}
            {formatRupees(result.feesPaise + result.taxPaise)}
            {result.refunds > 0 && ` · ${result.refunds} refunds made in Razorpay (${formatRupees(result.refundsPaise)})`}
          </p>
          {result.amountMismatch.length > 0 && (
            <ul className="text-destructive">
              {result.amountMismatch.map((m) => (
                <li key={m.paymentId}>
                  Order {m.orderNumber ?? "?"} ({m.paymentId}): the app took {formatRupees(m.appPaise)}, the report says {formatRupees(m.reportPaise)}
                </li>
              ))}
            </ul>
          )}
          {result.notSettled.length > 0 && (
            <div>
              <p className="font-medium">Not in this report yet</p>
              <ul className="text-muted-foreground">
                {result.notSettled.map((m) => (
                  <li key={m.paymentId}>
                    Order {m.orderNumber ?? "?"} · {m.paymentId} · {formatRupees(m.amountPaise)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.notInApp.length > 0 && (
            <p className="text-muted-foreground">
              {result.notInApp.length} payments in the report aren&apos;t QR orders of this day (
              {formatRupees(result.notInApp.reduce((s, m) => s + m.amountPaise, 0))}).
            </p>
          )}
          {result.matched === 0 && result.notSettled.length === 0 && result.amountMismatch.length === 0 && (
            <p className="text-muted-foreground">No online payments on this day.</p>
          )}
        </div>
      )}
    </div>
  );
}
