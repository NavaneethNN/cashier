import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { requireSuper } from "@/lib/auth/dal";
import { getRoles } from "@/lib/data/roles";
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
  return <RolesManager roles={await getRoles()} />;
}
