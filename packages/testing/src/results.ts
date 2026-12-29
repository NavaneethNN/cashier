import assert from "node:assert/strict";

/** What every server action answers (packages/core/src/action.ts). */
type Result = { ok: true } | { ok: false; error: string };

/** The action worked. */
export async function ok(result: Promise<Result>): Promise<void> {
  const r = await result;
  assert.ok(r.ok, r.ok ? "" : r.error);
}

/** The action was refused, with a message like this. */
export async function refused(result: Promise<Result>, why: RegExp): Promise<void> {
  const r = await result;
  assert.equal(r.ok, false, "it should have been refused");
  if (!r.ok) assert.match(r.error, why);
}
