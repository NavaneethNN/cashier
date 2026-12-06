import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession, sessionHome } from "@/lib/auth/dal";

/** The proxy normally redirects "/" before this renders; this is the authoritative fallback. */
export default function Home() {
  return (
    <Suspense>
      <RedirectHome />
    </Suspense>
  );
}

async function RedirectHome(): Promise<null> {
  const session = await getSession();
  redirect(session ? sessionHome(session) : "/login");
}
