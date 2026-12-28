import "server-only";
import { getQrSetting } from "@kg/qr/qr-setting";
import type { QrCapabilities } from "@kg/qr/order-status";
import { orderSectionsFinder } from "@kg/qr/section-people";
import { isTestMode } from "@kg/core/test-mode";
import { can, canCancelOrders, seesAllOrders } from "@/lib/permissions";
import { AuthorizationError, assertPermission, getSession, requirePermission, requireThat, type Session } from "./dal";

export { assertPermission };

/** What someone may do with QR orders, from their role's Orders permission (Read only: look, Edit: change status). */
export const qrCaps = (session: Session): QrCapabilities => ({
  changes: can(session.access, "qr_orders", "EDIT"),
  cancels: canCancelOrders(session.access),
});

/** The sections whose orders someone sees and changes: null is every section (the office), a role tied to sections those, floor staff where they are today. */
export async function orderSections(session: Session): Promise<string[] | null> {
  const tied = session.access.orderSections;
  // Test mode lifts the roster, for orders as for counting, but not what the role is tied to.
  if (seesAllOrders(session.access) || (tied.length === 0 && (await isTestMode()))) return null;
  return (await orderSectionsFinder())(session.userId, tied);
}

export type OrderEditor = { session: Session; caps: QrCapabilities; sections: string[] | null };

/** For changing QR orders: signed in, QR ordering on, and Edit on Orders. The caller checks the order against `sections`. */
export async function assertChangesOrders(): Promise<OrderEditor> {
  const session = await getSession();
  if (!session) throw new AuthorizationError("Your session has ended. Sign in again.");
  if (!(await getQrSetting()).enabled) throw new AuthorizationError("QR ordering is off.");
  const caps = qrCaps(session);
  if (!caps.changes) throw new AuthorizationError("Your role can't change QR orders.");
  return { session, caps, sections: await orderSections(session) };
}

/** For what only the office does with QR orders, like recording cash given back. */
export async function assertOrderOffice(): Promise<Session> {
  const { session } = await assertChangesOrders();
  if (!seesAllOrders(session.access)) throw new AuthorizationError("Only the office can do this.");
  return session;
}

/** For the staff Orders page: whoever may view orders. */
export const requireOrders = () => requirePermission("qr_orders");
/** For the office's order page: every section's orders, past days and cash to give back. */
export const requireOrderOffice = () => requireThat((s) => seesAllOrders(s.access));
