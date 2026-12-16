import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { FormSkeleton } from "@/components/skeletons";
import { requireAdmin } from "@/lib/auth/dal";
import { getTestDataSummary, getTestMode } from "@/lib/data/mode";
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
  await requireAdmin();
  const [mode, summary] = await Promise.all([getTestMode(), getTestDataSummary()]);
  return <TestModePanel mode={mode} summary={summary} />;
}
