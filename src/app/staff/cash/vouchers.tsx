"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { resendVoucher } from "@/actions/vouchers";
import { Button } from "@/components/ui/button";
import { VoucherCamera } from "@/components/voucher-camera";
import { VoucherPhoto } from "@/components/voucher-photo";
import { useAction } from "@/hooks/use-action";
import { formatRupees } from "@/lib/cash";
import type { VoucherView } from "@/lib/data/cash";
import { VOUCHER_LABEL, type VoucherStatus } from "@/lib/vouchers";
import { cn } from "cn";

const TONE: Record<VoucherStatus, string> = {
  PENDING: "text-warning",
  VERIFIED: "text-success",
  REJECTED: "text-destructive",
};

/**
 * A day's vouchers with where each stands. A rejected one can get a new live
 * photo while the record is Submitted: it is then checked again and counts
 * in the cash again.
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
  return (
    <li className="flex items-start gap-3 rounded-lg bg-muted px-3 py-2 text-xs" data-testid="cash-voucher">
      <VoucherPhoto photoId={v.photoId} label={`Voucher ${n} · ${formatRupees(v.amount)}`} className="size-12" />
      <div className="min-w-0 flex-1">
        <p>
          Voucher {formatRupees(v.amount)} · <span className={cn("font-medium", TONE[v.status])}>{VOUCHER_LABEL[v.status].staff}</span>
        </p>
        {v.note && <p className="text-destructive">Reason: “{v.note}”</p>}
        {v.status === "REJECTED" && canResend && (
          <Button size="sm" variant="outline" className="mt-1.5" disabled={action.pending} onClick={() => setCamera(true)} data-testid="cash-voucher-resend">
            <Camera /> Send a new photo
          </Button>
        )}
      </div>
      <VoucherCamera
        open={camera}
        onOpenChange={setCamera}
        title={`New photo of the ${formatRupees(v.amount)} voucher`}
        onDone={async (photoId) => {
          if (await action.run({ id: v.id, photoId })) router.refresh();
        }}
      />
    </li>
  );
}
