"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { findQrPayment } from "@/actions/order";
import { cartKey, goalKey, payingKey } from "@/lib/guest-storage";
import { sleep } from "@/lib/reach";

/**
 * Back after the page closed while paying: if the payment went through, go to its order.
 * `onRefund`: the payment came too late to make the order, with its amount.
 */
export function usePaidReturn(token: string, onRefund: (amountPaise: number) => void) {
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
        return router.push(r.data.path);
      }
    };
    void look();
    return () => {
      stopped = true;
    };
  }, [token, router, onRefund]);
}
