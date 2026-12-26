import "server-only";
import { getQrSetting } from "@/lib/data/qr-setting";
import { can, usesQrStaffPages } from "@/lib/permissions";
import type { QrCapabilities } from "@/lib/qr/order-status";
import { AuthorizationError, assertPermission, getSession, requireThat, type Session } from "./dal";

export { assertPermission };

export type QrCaps = QrCapabilities & { takesPayments: boolean };

/** What someone may do with QR orders, from their role. */
export function qrCaps(session: Session): QrCaps {
  const a = session.access;
  return {
    prepares: a.isSuper || a.preparesOrders,
    handsOver: a.isSuper || a.handsOverOrders,
    takesPayments: a.isSuper || a.takesQrPayments,
    manages: can(a, "qr_orders", "EDIT"),
  };
}

/** For QR order actions: signed in, QR ordering on, and some QR work in their role. */
export async function assertThatQr(): Promise<{ session: Session; caps: QrCaps }> {
  const session = await getSession();
  if (!session) throw new AuthorizationError("Your session has ended. Sign in again.");
  if (!(await getQrSetting()).enabled) throw new AuthorizationError("QR ordering is off.");
  const caps = qrCaps(session);
  if (!caps.prepares && !caps.handsOver && !caps.takesPayments && !caps.manages) throw new AuthorizationError("Your role doesn't handle QR orders.");
  return { session, caps };
}

/** For the staff order pages: signed in with a QR switch (or a super admin). */
export const requireQrStaff = () => requireThat((s) => usesQrStaffPages(s.access));
