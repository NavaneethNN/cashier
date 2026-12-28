import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { getStaffAccounts } from "@/lib/data/accounts";
import { getRoles } from "@/lib/data/roles";
import { formatDateTime } from "@kg/core/dates";
import { canManageRole, hasOffice, pinSetByAdmin } from "@/lib/permissions";
import { getQrSetting } from "@kg/qr/qr-setting";
import { activeSections } from "@kg/qr/section-people";
import { StaffManager } from "./staff-manager";

export const metadata: Metadata = { title: "Staff" };

export default function StaffAdminPage() {
  return (
    <>
      <PageHeader
        title="Staff"
      />
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <Staff />
      </Suspense>
    </>
  );
}

async function Staff() {
  const session = await requirePermission("staff");
  const isSuper = session.access.isSuper;
  const [staff, roles, sections, { noDeliveries }] = await Promise.all([getStaffAccounts(), getRoles(), isSuper ? activeSections() : [], getQrSetting()]);
  const tied = new Set(staff.flatMap((s) => [...s.access.orderSections, ...s.roleAccess.orderSections]));
  const giveable = roles.filter((r) => canManageRole(session.access, r.access));
  // New people get the role most people have, unless another is picked.
  const usual = [...giveable].sort((a, b) => b.people - a.people)[0];
  return (
    <PermitProvider access={session.access} area="staff">
      <StaffManager
        roles={giveable.map((r) => ({ id: r.id, name: r.name, adminSetsPin: pinSetByAdmin(r.access) }))}
        sections={sections.filter((s) => !noDeliveries.includes(s.id) || tied.has(s.id))}
        defaultRoleId={usual?.id ?? ""}
        takenIds={staff.map((s) => s.username)}
        staff={staff.map((s) => ({
          id: s.id,
          username: s.username,
          fullName: s.fullName,
          roleId: s.roleId,
          roleName: s.roleName,
          look: hasOffice(s.access) ? "office" : s.access.teamLeader ? "leader" : "staff",
          isActive: s.isActive,
          hasPin: s.hasPin,
          adminSetsPin: pinSetByAdmin(s.access),
          self: s.id === session.userId,
          manageable: s.id !== session.userId && canManageRole(session.access, s.access),
          pinChangedAt: formatDateTime(s.passwordChangedAt),
          changes: s.changes,
          access: isSuper && !s.access.isSuper && s.id !== session.userId ? { role: s.roleAccess, now: s.access, version: s.accessVersion } : null,
        }))}
      />
    </PermitProvider>
  );
}
