import { getBusinessDate } from "@kg/core/dates";
import { getQrSetting } from "@kg/qr/qr-setting";
import { getCountingSections, getSession } from "@/lib/auth/dal";
import { can } from "@/lib/permissions";
import { takesOrders, workTabs } from "@/lib/work-tabs";
import { WorkTabs } from "./work-tabs";

/** On every staff and office page, for floor staff: the tabs between their jobs, and the banner for new QR orders. */
export async function WorkBar() {
  const session = await getSession();
  if (!session) return null;
  const { access } = session;
  if (!access.onRoster && !takesOrders(access)) return null;
  const [qr, counting] = await Promise.all([getQrSetting(), access.countsStock ? getCountingSections(session.userId, getBusinessDate()) : []]);
  const tabs = workTabs(access, { qrOn: qr.enabled, counting: counting.map((s) => s.slug) });
  const orders = qr.enabled && takesOrders(access);
  if (tabs.length === 0 && !orders) return null;
  return <WorkTabs tabs={tabs} orders={orders} announce={can(access, "qr_orders", "EDIT")} />;
}
