"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ReceiptText, X } from "lucide-react";
import { reviewVoucher } from "@/actions/vouchers";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { usePermit } from "@/components/permit";
import { Button } from "@/components/ui/button";
import { VoucherPhoto } from "@/components/voucher-photo";
import { useAction } from "@/hooks/use-action";
import { formatRupees } from "@/lib/cash";
import type { AdminCashRow, VoucherView } from "@/lib/data/cash";
import { formatDateTime } from "@/lib/dates";
import { VOUCHER_LABEL, VOUCHER_NOTE_MAX, type VoucherStatus } from "@/lib/vouchers";
import { cn } from "cn";

const TONE: Record<VoucherStatus, string> = {
  PENDING: "border-warning/40 bg-warning/10 text-warning",
  VERIFIED: "border-success/30 bg-success/10 text-success",
  REJECTED: "border-destructive/30 bg-destructive/10 text-destructive",
};

type Item = { v: VoucherView; row: AdminCashRow };

/**
 * The day's vouchers: each staff member's voucher amount and its live photo,
 * with Verify / Reject for the duty officer or admin. A record cannot be
 * locked while one of its vouchers is waiting.
 */
export function VouchersPanel({ rows }: { rows: AdminCashRow[] }) {
  const items: Item[] = rows.flatMap((row) => (row.declaration?.vouchers ?? []).map((v) => ({ v, row })));
  if (items.length === 0) return null;
  const toCheck = items.filter((i) => i.v.status === "PENDING" && !i.row.own).length;
  // Waiting first, then by name.
  items.sort((a, b) => Number(b.v.status === "PENDING") - Number(a.v.status === "PENDING") || a.row.fullName.localeCompare(b.row.fullName));
  return (
    <section className="rounded-2xl border bg-card" data-testid="admin-vouchers">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h3 className="flex items-center gap-2 font-semibold">
          <ReceiptText className="size-5 text-primary" /> Vouchers
        </h3>
        {toCheck > 0 && (
          <span className="rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning">
            {toCheck} to check
          </span>
        )}
      </header>
      <ul className="divide-y">
        {items.map((i) => (
          <Row key={i.v.id} item={i} />
        ))}
      </ul>
    </section>
  );
}

function Row({ item: { v, row } }: { item: Item }) {
  const router = useRouter();
  const { canEdit } = usePermit();
  const action = useAction(reviewVoucher);
  const [dialog, setDialog] = useState<"verify" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const d = row.declaration!;
  const run = async (verify: boolean) => {
    if (await action.run({ id: v.id, verify, note, version: d.version })) {
      setDialog(null);
      setNote("");
      router.refresh();
    }
  };
  const label = `${row.fullName} · ${formatRupees(v.amount)}`;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-testid={`admin-voucher-${row.username}`}>
      {v.photoId ? (
        <VoucherPhoto photoId={v.photoId} label={label} />
      ) : (
        <span className="flex size-16 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground" aria-hidden>
          <ReceiptText className="size-5" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {row.fullName} <span className="font-mono text-xs text-muted-foreground">{row.username}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          Added {formatDateTime(v.createdAt)}
          {v.verifiedAt && ` · ${v.status === "REJECTED" ? "rejected" : "verified"} by ${v.verifiedBy ?? "someone"} ${formatDateTime(v.verifiedAt)}`}
          {v.previousPhotoIds.length > 0 && ` · new photo after ${v.previousPhotoIds.length === 1 ? "a rejection" : `${v.previousPhotoIds.length} rejections`}`}
        </p>
        {v.description && (
          <p className="text-sm" data-testid="admin-voucher-description">
            “{v.description}”
          </p>
        )}
        {v.note && <p className="text-xs text-destructive">Reason: “{v.note}”</p>}
      </div>
      <span className="text-base font-semibold tabular-nums">{formatRupees(v.amount)}</span>
      <span className={cn("inline-flex h-6 items-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap", TONE[v.status])} data-testid="admin-voucher-status">
        {VOUCHER_LABEL[v.status].admin}
      </span>
      {canEdit && !row.own && v.status === "PENDING" && (
        <span className="flex gap-2">
          <Button size="sm" onClick={() => setDialog("verify")} data-testid="admin-voucher-verify">
            <Check /> Verify
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDialog("reject")} data-testid="admin-voucher-reject">
            <X /> Reject
          </Button>
        </span>
      )}
      <ConfirmDialog
        open={dialog === "verify"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Verify ${formatRupees(v.amount)} voucher?`}
        description={
          v.photoId
            ? `${row.fullName}. Check that the photo shows this amount before you verify.`
            : `${row.fullName}${v.description ? `: “${v.description}”` : ""}. Check this voucher and its amount before you verify.`
        }
        confirmLabel="Verify"
        pending={action.pending}
        onConfirm={() => run(true)}
      >
        {v.photoId && <VoucherPhoto photoId={v.photoId} label={label} className="h-48 w-full" />}
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === "reject"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Reject ${formatRupees(v.amount)} voucher?`}
        description={`It will be taken off ${row.fullName}'s cash total. They can send it again${v.photoId ? " with a new photo" : ""}.`}
        confirmLabel="Reject"
        destructive
        pending={action.pending}
        onConfirm={() => run(false)}
      >
        <label className="grid gap-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">Why is it rejected?</span>
          <textarea
            value={note}
            maxLength={VOUCHER_NOTE_MAX}
            onChange={(e) => {
              setNote(e.target.value);
              action.setFieldErrors({});
            }}
            rows={2}
            placeholder="e.g. The amount can't be read"
            className={cn("rounded-lg border bg-background px-3 py-2 text-base", action.fieldErrors.note && "border-destructive")}
            data-testid="admin-voucher-note"
          />
        </label>
      </ConfirmDialog>
    </li>
  );
}
