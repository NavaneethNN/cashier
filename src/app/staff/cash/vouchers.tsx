"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Pencil, ReceiptText } from "lucide-react";
import { resendVoucher } from "@/actions/vouchers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VoucherCamera } from "@/components/voucher-camera";
import { VoucherPhoto } from "@/components/voucher-photo";
import { useAction } from "@/hooks/use-action";
import { formatRupees } from "@/lib/cash";
import type { VoucherView } from "@/lib/data/cash";
import { VOUCHER_DESCRIPTION_MAX, VOUCHER_LABEL, type VoucherStatus } from "@/lib/vouchers";
import { cn } from "cn";

const TONE: Record<VoucherStatus, string> = {
  PENDING: "text-warning",
  VERIFIED: "text-success",
  REJECTED: "text-destructive",
};

/**
 * A day's vouchers with where each stands. A rejected one can be sent again
 * while the record is Submitted (with a new live photo, or a corrected
 * description if it was made without one): it is then checked again and
 * counts in the cash again.
 */
export function MyVouchers({ vouchers, canResend }: { vouchers: VoucherView[]; canResend: boolean }) {
  return (
    <ul className="mt-2 space-y-1.5" data-testid="cash-vouchers">
      {vouchers.map((v, i) => (
        <Row key={v.id} v={v} n={i + 1} canResend={canResend} />
      ))}
    </ul>
  );
}

function Row({ v, n, canResend }: { v: VoucherView; n: number; canResend: boolean }) {
  const router = useRouter();
  const action = useAction(resendVoucher);
  const [camera, setCamera] = useState(false);
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState(v.description ?? "");
  const label = `Voucher ${n} · ${formatRupees(v.amount)}`;
  return (
    <li className="flex items-start gap-3 rounded-lg bg-muted px-3 py-2 text-xs" data-testid="cash-voucher">
      {v.photoId ? (
        <VoucherPhoto photoId={v.photoId} label={label} className="size-12" />
      ) : (
        <span className="flex size-12 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground" aria-hidden>
          <ReceiptText className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p>
          Voucher {formatRupees(v.amount)} · <span className={cn("font-medium", TONE[v.status])}>{VOUCHER_LABEL[v.status].staff}</span>
        </p>
        {v.description && <p className="text-muted-foreground">“{v.description}”</p>}
        {v.note && <p className="text-destructive">Reason: “{v.note}”</p>}
        {v.status === "REJECTED" && canResend && v.photoId && (
          <Button size="sm" variant="outline" className="mt-1.5" disabled={action.pending} onClick={() => setCamera(true)} data-testid="cash-voucher-resend">
            <Camera /> Send a new photo
          </Button>
        )}
        {v.status === "REJECTED" && canResend && !v.photoId && !editing && (
          <Button size="sm" variant="outline" className="mt-1.5" onClick={() => setEditing(true)} data-testid="cash-voucher-resend">
            <Pencil /> Correct and send again
          </Button>
        )}
        {editing && (
          <form
            className="mt-1.5 grid gap-1.5"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await action.run({ id: v.id, description })) {
                setEditing(false);
                router.refresh();
              }
            }}
          >
            <Input
              value={description}
              maxLength={VOUCHER_DESCRIPTION_MAX}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is the voucher for?"
              aria-label="What is the voucher for?"
              className="h-9 bg-card text-sm"
              data-testid="cash-voucher-description"
            />
            {action.fieldErrors.description && <span className="text-destructive">{action.fieldErrors.description}</span>}
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={action.pending || !description.trim()} data-testid="cash-voucher-send">
                Send again
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={action.pending} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>
      {v.photoId && (
        <VoucherCamera
          open={camera}
          onOpenChange={setCamera}
          title={`New photo of the ${formatRupees(v.amount)} voucher`}
          onDone={async (photoId) => {
            if (await action.run({ id: v.id, photoId })) router.refresh();
          }}
        />
      )}
    </li>
  );
}
