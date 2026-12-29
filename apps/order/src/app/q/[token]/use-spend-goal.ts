"use client";

import { useCallback, useEffect, useState } from "react";
import { goalKey, type KeptGoal, readGoal } from "@/lib/guest-storage";

/** The spend target kept in this tab (Admin → Upsell → Spend target), when it is on; `keepGoal` changes or forgets it. */
export function useSpendGoal(token: string, spendTarget: boolean) {
  const [goal, setGoal] = useState<KeptGoal | null>(null);
  useEffect(() => {
    // Read once the page is in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (spendTarget) setGoal(readGoal(token));
  }, [token, spendTarget]);
  const keepGoal = useCallback(
    (next: KeptGoal | null) => {
      setGoal(next);
      try {
        if (next) sessionStorage.setItem(goalKey(token), JSON.stringify(next));
        else sessionStorage.removeItem(goalKey(token));
      } catch {}
    },
    [token],
  );
  return { goal, keepGoal };
}
