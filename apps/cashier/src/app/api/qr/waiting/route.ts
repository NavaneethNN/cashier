import { after } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { orderSections } from "@/lib/auth/qr";
import { can } from "@/lib/permissions";
import { attentionFor } from "@/lib/qr/attention";
import { closedCount } from "@kg/qr/batches";
import { recentRuns } from "@kg/qr/batch-store";
import { getOpenOrders, qrBoardVersion } from "@kg/qr/orders";
import { paymentUpkeep } from "@kg/qr/payment-safety";
import { getQrSetting } from "@kg/qr/qr-setting";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/qr/waiting?v=<version> → { version, orders? }: the orders of this person's sections that
 * wait for them, for the tab count and the banner on every staff screen. While nothing changed since
 * `v` it answers with the stamp alone. Like /api/qr/live, payments whose order never arrived are looked
 * for behind the answer. A group of Interval Mode or timer mode closing counts as a change: its
 * orders come as one "batch" entry then, instead of one by one.
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401, headers: NO_STORE });
  if (!can(session.access, "qr_orders")) return Response.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  const setting = await getQrSetting();
  if (!setting.enabled) return Response.json({ version: "off", orders: [] }, { headers: NO_STORE });
  after(paymentUpkeep);
  // The person's sections are part of the stamp: a move on the Duty Roster counts as a change.
  const [stamp, sections, batching] = await Promise.all([qrBoardVersion(), orderSections(session), recentRuns()]);
  const version = `${stamp}|${sections?.join(",") ?? "all"}|${closedCount(batching.runs, batching.now)}`;
  if (new URL(request.url).searchParams.get("v") === version) return Response.json({ version }, { headers: NO_STORE });
  const orders = sections?.length === 0 ? [] : attentionFor(await getOpenOrders(), sections, setting, batching);
  return Response.json({ version, orders }, { headers: NO_STORE });
}
