export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Asks the server again when it can't be reached, for about 15 seconds: reception inside a hall comes and goes. */
export async function reach<T>(ask: () => Promise<T>): Promise<T | null> {
  for (const wait of [1000, 2000, 4000, 8000, 0]) {
    try {
      return await ask();
    } catch {
      if (wait) await sleep(wait);
    }
  }
  return null;
}
