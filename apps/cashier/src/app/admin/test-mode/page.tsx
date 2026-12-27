import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { FormSkeleton } from "@/components/skeletons";
import { PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { getTestDataSummary, getTestMode } from "@kg/core/test-mode";
import { TestModePanel } from "./test-mode-panel";

export const metadata: Metadata = { title: "Test mode" };

export default function TestModePage() {
  return (
    <>
      <PageHeader
        title="Test Mode"
      />
      <Suspense fallback={<FormSkeleton fields={3} />}>
        <TestMode />
      </Suspense>
    </>
  );
}

async function TestMode() {
  const session = await requirePermission("test_mode");
  const [mode, summary] = await Promise.all([getTestMode(), getTestDataSummary()]);
  return (
    <PermitProvider access={session.access} area="test_mode">
      <TestModePanel mode={mode} summary={summary} />
    </PermitProvider>
  );
}
