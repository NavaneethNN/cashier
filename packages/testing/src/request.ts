import { AsyncLocalStorage } from "node:async_hooks";

/** Who a piece of test code is signed in as. Kept per call, so several people can act at the same time. */
type Request = { cookies: Record<string, string> };

const store = new AsyncLocalStorage<Request>();

export const request = (): Request => store.getStore() ?? { cookies: {} };

export const withCookies = <T>(cookies: Record<string, string>, run: () => Promise<T>): Promise<T> => store.run({ cookies }, run);

const later: Promise<unknown>[] = [];

/** Next's `after`: work done once the answer is sent (alerts to phones). */
export function runLater(task: (() => unknown) | Promise<unknown>): void {
  const done = typeof task === "function" ? Promise.resolve().then(task) : task;
  // Reported by `settled`, not as an unhandled rejection.
  done.catch(() => {});
  later.push(done);
}

/** Waits for that work, and fails if any of it failed. */
export async function settled(): Promise<void> {
  while (later.length) await Promise.all(later.splice(0));
}
