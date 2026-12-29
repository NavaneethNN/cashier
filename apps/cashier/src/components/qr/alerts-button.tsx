"use client";

import { useEffect, useState } from "react";
import { Loader2, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { qrAlertKey, subscribeQrAlerts, unsubscribeQrAlerts } from "@/actions/qr-alerts";
import { Button } from "@kg/ui/button";

type State = "checking" | "unsupported" | "blocked" | "off" | "on" | "busy";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  return navigator.serviceWorker.register("/qr-sw.js", { scope: "/" });
}

/** Turns QR order alerts on or off on this phone (new orders to make, ones to deliver). */
export function QrAlertsButton() {
  const [state, setState] = useState<State>("checking");

  useEffect(() => {
    let live = true;
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported" as const;
      if (Notification.permission === "denied") return "blocked" as const;
      const reg = await navigator.serviceWorker.getRegistration("/");
      return (await reg?.pushManager.getSubscription()) ? ("on" as const) : ("off" as const);
    })()
      .then((s) => live && setState(s))
      .catch(() => live && setState("unsupported"));
    return () => {
      live = false;
    };
  }, []);

  if (state === "checking" || state === "unsupported") return null;
  if (state === "blocked")
    return (
      <p className="hidden shrink-0 text-xs sm:block text-muted-foreground" title="Allow notifications for this site in the browser's settings to get alerts.">
        Alerts blocked
      </p>
    );

  return (
    <Button
      variant="outline"
      size="lg"
      disabled={state === "busy"}
      aria-label={state === "on" ? "Turn phone alerts off" : "Turn phone alerts on"}
      data-testid="qr-alerts"
      onClick={async () => {
        const was = state;
        setState("busy");
        try {
          const reg = await registration();
          await navigator.serviceWorker.ready;
          if (was === "on") {
            const sub = await reg.pushManager.getSubscription();
            if (sub) {
              await unsubscribeQrAlerts({ endpoint: sub.endpoint });
              await sub.unsubscribe();
            }
            toast.success("Alerts are off for this phone.");
            return setState("off");
          }
          if ((await Notification.requestPermission()) !== "granted") return setState("blocked");
          const key = await qrAlertKey();
          if (!key.ok || !key.data) throw new Error(key.ok ? "No key" : key.error);
          const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.data.publicKey) });
          const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
          const saved = await subscribeQrAlerts({ endpoint: json.endpoint, keys: json.keys });
          if (!saved.ok) throw new Error(saved.error);
          toast.success("Alerts are on for this phone.");
          setState("on");
        } catch (e) {
          toast.error(e instanceof Error && e.message ? e.message : "Couldn't turn alerts on in this browser.");
          setState(was);
        }
      }}
    >
      {state === "busy" ? <Loader2 className="animate-spin" /> : state === "on" ? <Smartphone className="text-emerald-700" /> : <Smartphone />}
      <span className="hidden sm:inline">{state === "on" ? "Turn alerts off" : "Turn alerts on"}</span>
    </Button>
  );
}
