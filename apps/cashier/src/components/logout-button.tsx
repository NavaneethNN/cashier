"use client";

import { LogOut } from "lucide-react";
import { logout } from "@/actions/auth";
import { SubmitButton } from "@/components/submit-button";

/** This phone's QR order alerts, if they are on. Never holds up signing out. */
async function phoneAlerts(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const found = navigator.serviceWorker.getRegistration("/").then((reg) => reg?.pushManager?.getSubscription() ?? null);
  const giveUp = new Promise<null>((resolve) => setTimeout(resolve, 1000, null));
  return Promise.race([found, giveUp]).catch(() => null);
}

/** Signs out, and turns off this phone's order alerts: they belong to the person, not the phone. */
export function LogoutButton({ className, iconOnly = false }: { className?: string; iconOnly?: boolean }) {
  return (
    <form
      action={async () => {
        const alerts = await phoneAlerts();
        void alerts?.unsubscribe().catch(() => {});
        await logout(alerts?.endpoint);
      }}
      className={className}
    >
      <SubmitButton variant="outline" size={iconOnly ? "icon-lg" : "lg"} aria-label="Log out">
        <LogOut />
        {!iconOnly && "Log out"}
      </SubmitButton>
    </form>
  );
}
