import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, FlaskConical, Info } from "lucide-react";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireStaff } from "@/lib/auth/dal";
import { getSections } from "@/lib/data/sections";

export const metadata: Metadata = { title: "Practice counting" };

/**
 * The practice menu, opened from the "Practice counting" button on My duties. It is kept on
 * its own page so practice is never mistaken for the real closing count.
 */
export default function PracticeMenuPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur supports-backdrop-filter:bg-card/80">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-1">
            <Link
              href="/staff"
              className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Back to my duties"
            >
              <ChevronLeft className="size-5" />
            </Link>
            <Brand />
          </div>
          <LogoutButton iconOnly />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-5 pb-16">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Practice counting</h1>
          <p className="text-sm text-muted-foreground">Choose a section to practise on.</p>
        </div>
        <div
          className="flex items-start gap-3 rounded-2xl border border-warning/50 bg-warning/10 p-4"
          data-testid="practice-warning"
        >
          <FlaskConical className="mt-0.5 size-5 shrink-0 text-warning" />
          <div className="space-y-1 text-sm">
            <p className="font-semibold">Practice only: nothing here is sent to the admin.</p>
            <p className="text-muted-foreground">
              For your real count, go back to My duties and press <b className="text-foreground">Closing count</b> on
              your section.
            </p>
          </div>
        </div>
        <Suspense fallback={<SectionsSkeleton />}>
          <PracticeSections />
        </Suspense>
      </main>
    </div>
  );
}

async function PracticeSections() {
  await requireStaff();
  const sections = (await getSections()).filter((s) => s.isActive);
  if (sections.length === 0) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-dashed p-5">
        <Info className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        <p className="font-medium">There are no sections to practise on yet.</p>
      </div>
    );
  }
  return (
    <ul className="divide-y rounded-2xl border bg-card" data-testid="practice-sections">
      {sections.map((s) => (
        <li key={s.id}>
          <Link
            href={`/staff/practice/${s.slug}`}
            className="flex h-14 items-center justify-between gap-3 px-4 text-sm font-medium transition-colors hover:bg-muted/50"
          >
            {s.name}
            <ChevronRight className="size-5 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SectionsSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-14 w-full rounded-xl" />
      ))}
    </div>
  );
}
