"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { findQrPayment } from "@/actions/order";
import { cartKey, goalKey, payingKey } from "@/lib/guest-storage";
import { keepOrder } from "@/lib/order-history";
import { sleep } from "@/lib/reach";

/**
 * Back after the page closed while paying: if the payment went through, its order joins the history and is opened.
 * `onRefund`: the payment came too late to make the order, with its amount. `stay`: on the history page, where it shows.
 */
export function usePaidReturn(token: string, test: string | null, onRefund: (amountPaise: number) => void, stay = false) {
  const router = useRouter();
  useEffect(() => {
    const saved = localStorage.getItem(payingKey(token));
    const [idempotencyKey, at] = (saved ?? "").split("|");
    if (!idempotencyKey) return;
    if (!(Date.now() - Number(at) < 3 * 24 * 3600_000)) return localStorage.removeItem(payingKey(token));
    let stopped = false;
    const look = async () => {
      // A payment just made may still be on its way from the bank: asked a few times. Later, once each time the page opens.
      const times = Date.now() - Number(at) < 15 * 60_000 ? 6 : 1;
      for (let n = 0; n < times; n++) {
        if (n > 0) await sleep(11_000);
        if (stopped || localStorage.getItem(payingKey(token)) !== saved) return;
        const r = await findQrPayment({ idempotencyKey }).catch(() => null);
        if (!r?.ok || !r.data) continue;
        if (stopped || localStorage.getItem(payingKey(token)) !== saved) return;
        localStorage.removeItem(payingKey(token));
        if (r.data.kind === "refund") return onRefund(r.data.amountPaise);
        localStorage.removeItem(cartKey(token));
        // The order may have used the spend target: the bill asks again next time.
        sessionStorage.removeItem(goalKey(token));
        keepOrder({ ...r.data, token, test });
        if (!stay) router.push(r.data.path);
        return;
      }
    };
    void look();
    return () => {
      stopped = true;
    };
  }, [token, test, router, onRefund, stay]);
}
