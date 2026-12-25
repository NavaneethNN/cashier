import type { NextRequest } from "next/server";
import { getCountingSections, getSession } from "@/lib/auth/dal";
import { getLiveState, writeLive } from "@/lib/data/live";
import { getBusinessDate } from "@/lib/dates";
import type { LiveStage, LiveWriteBody } from "@/lib/live-types";
import { parseQuantity, toDbQuantity } from "@/lib/quantity";
import { isCountShift } from "@/lib/count-shift";
import { mayFillCountShift } from "@/lib/data/shifts";
import { getEveningGate } from "@/lib/data/evening-gate";
import { eveningLockedMessage } from "@/lib/evening-gate";
import { uuidSchema } from "@/lib/validation";
import { isStaffRole } from "@/lib/roles";

/*
 * Live, shared counting for everyone allocated to a section today.
 *   GET  ?section=<id>&date=YYYY-MM-DD&shift=MORNING|EVENING[&stage=OPENING|CLOSING][&since=ISO] → LiveSnapshot
 *   POST LiveWriteBody                                                     → { ok, conflict }
 * Devices poll GET every few seconds while visible: one session lookup, one
 * allocation lookup and one indexed query per poll.
 */

const NO_STORE = { "Cache-Control": "no-store" };
const STAGES = new Set<LiveStage>(["OPENING", "CLOSING"]);
const MAX_CHANGES = 500;

/** The signed-in staff member and the section, if they are allocated to it today. */
async function counter(sectionId: unknown, businessDate: string) {
  if (!uuidSchema.safeParse(sectionId).success) return null;
  const session = await getSession();
  if (!session || !isStaffRole(session.role)) return null;
  const section = (await getCountingSections(session.userId, businessDate)).find((s) => s.id === sectionId);
  return section ? { session, section } : null;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const today = getBusinessDate();
  if (params.get("date") !== today) return Response.json({ rollover: true }, { headers: NO_STORE });
  const access = await counter(params.get("section"), today);
  if (!access) return Response.json({ error: "Not allocated" }, { status: 403, headers: NO_STORE });
  const shift = params.get("shift");
  if (!isCountShift(shift)) return Response.json({ error: "Invalid shift" }, { status: 400, headers: NO_STORE });

  const stageParam = params.get("stage");
  const stage = stageParam && STAGES.has(stageParam as LiveStage) ? (stageParam as LiveStage) : null;
  const since = params.get("since");
  const sinceValid = since && !Number.isNaN(Date.parse(since)) ? since : null;

  const snapshot = await getLiveState(access.section.id, today, shift, stage, sinceValid);
  return Response.json(snapshot, { headers: NO_STORE });
}

/** Same-origin check for this cookie-authenticated JSON endpoint (defence in depth on top of SameSite=Lax). */
function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });

  let body: LiveWriteBody;
  try {
    body = (await request.json()) as LiveWriteBody;
  } catch {
    return Response.json({ error: "Invalid body" }, { status: 400 });
  }
  if (body?.businessDate !== getBusinessDate()) return Response.json({ rollover: true }, { status: 409 });
  const access = await counter(body.sectionId, body.businessDate);
  if (!access) return Response.json({ error: "Not allocated" }, { status: 403 });

  if (!STAGES.has(body.stage) || !isCountShift(body.shift) || !uuidSchema.safeParse(body.device).success || !Array.isArray(body.changes)) {
    return Response.json({ error: "Invalid body" }, { status: 400 });
  }
  // A Morning or Mid shift fills the morning closing only: no shared counting into the evening closing either.
  if (!(await mayFillCountShift(access.session.userId, body.businessDate, body.shift))) {
    return Response.json({ error: "Your shift fills the morning closing only" }, { status: 403 });
  }
  // No shared counting into the evening closing before every section's morning closing is in
  // (a device letting go of its claim, with nothing to write, is always let through).
  const writes = body.changes.length > 0 || (body.claim !== undefined && body.claim !== null);
  if (body.shift === "EVENING" && writes) {
    const gate = await getEveningGate(body.businessDate);
    if (!gate.open) return Response.json({ error: eveningLockedMessage(gate.pending), eveningLocked: true }, { status: 403 });
  }
  if (body.changes.length > MAX_CHANGES) return Response.json({ error: "Too many changes" }, { status: 400 });
  if (body.claim !== undefined && body.claim !== null && !uuidSchema.safeParse(body.claim).success) {
    return Response.json({ error: "Invalid claim" }, { status: 400 });
  }

  // Keyed by product: a repeated product keeps its last value (one upsert row per product).
  const byProduct = new Map<string, { productId: string; quantity: string | null }>();
  for (const c of body.changes) {
    if (!uuidSchema.safeParse(c?.productId).success) return Response.json({ error: "Invalid product" }, { status: 400 });
    if (c.quantity === null) {
      byProduct.set(c.productId, { productId: c.productId, quantity: null });
      continue;
    }
    const parsed = parseQuantity(c.quantity);
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
    byProduct.set(c.productId, { productId: c.productId, quantity: toDbQuantity(parsed.value) });
  }
  const changes = [...byProduct.values()];

  const { conflict } = await writeLive({
    sectionId: access.section.id,
    businessDate: body.businessDate,
    shift: body.shift,
    stage: body.stage,
    staffName: access.session.fullName,
    device: body.device,
    changes,
    claim: body.claim,
  });
  return Response.json({ ok: true, conflict });
}
