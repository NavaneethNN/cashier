import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getTestDataSummary, getTestMode } from "@/lib/data/mode";
import { TestModePanel } from "./test-mode-panel";

export const metadata: Metadata = { title: "Test mode" };

export default function TestModePage() {
  return (
    <>
      <PageHeader
        title="Test Mode"
        description="Try the app with staff using the real screens: anyone can count any section at any time, and nothing they enter mixes with real records."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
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
