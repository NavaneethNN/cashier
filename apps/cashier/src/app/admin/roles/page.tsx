import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { requireSuper } from "@/lib/auth/dal";
import { getRoles } from "@/lib/data/roles";
import { getQrSetting } from "@kg/qr/qr-setting";
import { activeSections } from "@kg/qr/section-people";
import { RolesManager } from "./roles-manager";

export const metadata: Metadata = { title: "Roles" };

export default function RolesPage() {
  return (
    <>
      <PageHeader title="Roles" description="What each role can open and change. Give people their role in Staff." />
      <Suspense fallback={<TableSkeleton rows={5} columns={3} />}>
        <Roles />
      </Suspense>
    </>
  );
}

async function Roles() {
  await requireSuper();
  const [roles, sections] = await Promise.all([getRoles(), activeSections()]);
  const { noDeliveries } = await getQrSetting();
  // One without deliveries stays only while a role is still tied to it, so it can be taken off.
  return (
    <RolesManager roles={roles} sections={sections.filter((s) => !noDeliveries.includes(s.id) || roles.some((r) => r.access.orderSections.includes(s.id)))} />
  );
}
