import Link from "next/link";
import { ArrowRight, Banknote } from "lucide-react";
import { CashStatusBadge } from "@/components/cash";
import type { Session } from "@/lib/auth/dal";
import { getCashHome, hasOwnCash } from "@/lib/data/cash";
import { formatDate } from "@kg/core/dates";
import { nothingToDeclare } from "@/lib/cash-window";
import { MY_CASH_PATH } from "@/lib/permissions";

/**
 * Someone's own cash for the day: one tap to declare it (My Cash). Nothing for people on the roster
 * (their staff page has it), nor for a role that declares no cash unless Vista shows them billing or something waits for them.
 */
export async function MyCashBanner({ session }: { session: Session }) {
  if (session.access.onRoster || session.passwordLogin) return null;
  const home = await getCashHome(session);
  if (!hasOwnCash(session, home)) return null;
  const { day, status, waiting, lockedNotice, rejectedVoucher } = home;
  const action = waiting !== null || lockedNotice !== null || rejectedVoucher;
  const text = action
    ? waiting === "EDIT_PENDING"
      ? "A correction to your cash needs your OK"
      : waiting === "LOCK_PENDING"
        ? "Your final cash figures need your OK"
        : lockedNotice !== null
          ? "Your cash was locked: see the result"
          : "A voucher was rejected: correct it and send it again"
    : status
      ? `Declared for ${formatDate(day.businessDate)}`
      : day.state === "OPEN"
        ? `Declare your cash for ${formatDate(day.businessDate)}`
        : nothingToDeclare(day.state)
          ? "No cash to declare today"
          : `Cash for ${formatDate(day.businessDate)}`;
  return (
    <Link
      href={MY_CASH_PATH}
      className={`flex items-center justify-between gap-3 rounded-2xl border p-4 transition-colors hover:bg-muted/40 ${action ? "border-warning/50 bg-warning/10" : "bg-card"}`}
      data-testid="my-cash-banner"
    >
      <span className="flex min-w-0 items-center gap-3">
        <Banknote className="size-5 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0">
          <span className="block text-sm font-medium">My cash</span>
          <span className="block text-sm text-muted-foreground">{text}</span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {status && <CashStatusBadge status={status} />}
        <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
      </span>
    </Link>
  );
}
