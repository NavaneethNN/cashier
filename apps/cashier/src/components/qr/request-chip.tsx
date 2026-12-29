import { Check, ChefHat, PackageCheck, Send } from "lucide-react";
import { cn } from "cn";
import type { OrderPart } from "@kg/qr/orders";
import { requestState, requestText } from "@kg/qr/routing";

const LOOK = {
  sent: { icon: Send, tone: "border-amber-300 bg-amber-50 text-amber-800" },
  making: { icon: ChefHat, tone: "border-sky-300 bg-sky-50 text-sky-800" },
  ready: { icon: PackageCheck, tone: "border-emerald-600 bg-emerald-600 text-white" },
  fetched: { icon: Check, tone: "border-emerald-300 bg-emerald-50 text-emerald-800" },
};

/** "Sent to Lobby", "Lobby is preparing", "Ready: pick up at Lobby", "Picked up from Lobby". */
export function RequestChip({ part, section, className }: { part: OrderPart; section: string; className?: string }) {
  const state = requestState(part);
  const { icon: Icon, tone } = LOOK[state];
  return (
    <span
      className={cn("flex w-fit items-center gap-1.5 rounded-md border px-2 py-0.5 text-sm font-semibold", tone, className)}
      data-testid={`qr-request-${state}`}
    >
      <Icon className="size-4 shrink-0" aria-hidden /> {requestText(state, section)}
    </span>
  );
}
