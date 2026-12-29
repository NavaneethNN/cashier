"use client";

import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";
import { useLiveHold } from "@kg/ui/hooks/use-live-hold";

type Result = { ok: true; message?: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Runs a server action in a transition and reports the outcome with a toast.
 * Exposes field errors from the last failed run.
 */
export function useAction<A extends unknown[]>(action: (...args: A) => Promise<Result>) {
  const [pending, startTransition] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // A live page (useLiveVersion) waits for the refresh this action brings.
  useLiveHold(pending);

  const run = useCallback(
    (...args: A) =>
      new Promise<boolean>((resolve) => {
        startTransition(async () => {
          try {
            const result = await action(...args);
            if (result.ok) {
              setFieldErrors({});
              if (result.message) toast.success(result.message);
              resolve(true);
            } else {
              setFieldErrors(result.fieldErrors ?? {});
              toast.error(result.error);
              resolve(false);
            }
          } catch {
            toast.error("Could not reach the server. Check your connection and try again.");
            resolve(false);
          }
        });
      }),
    [action],
  );

  return { run, pending, fieldErrors, setFieldErrors };
}
