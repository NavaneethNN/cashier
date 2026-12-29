"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@kg/ui/button";

const SIDE = 800;
const TARGET_BYTES = 200 * 1024;

/** Makes a chosen picture at most 800 px and about 200 KB, as JPEG on white (menu photos load on phones in a hall). */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This file isn't a picture the browser can open. Use a JPEG or PNG.");
  });
  const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let blob: Blob | null = null;
  for (const quality of [0.82, 0.7, 0.55, 0.4]) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= TARGET_BYTES) break;
  }
  if (!blob) throw new Error("The photo could not be prepared. Try another one.");
  return blob;
}

export function MenuPhoto({ id, name, className }: { id: string; name: string; className?: string }) {
  // Already small, and served from this site: next/image would only add a step.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/api/qr/menu-photos/${id}`} alt={name} loading="lazy" className={className} />;
}

/** Adds, changes or removes a menu item's photo. It is saved with the item. */
export function MenuPhotoField({ value, name, onChange }: { value: string | null; name: string; onChange: (id: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const blob = await shrink(file);
      const res = await fetch("/api/qr/menu-photos", { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
      const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !body.id) throw new Error(body.error ?? "The photo could not be sent. Try again.");
      onChange(body.id);
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "Could not reach the server. Check your connection and try again."
          : e instanceof Error
            ? e.message
            : "The photo could not be sent.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      {value ? (
        <MenuPhoto id={value} name={name || "Photo"} className="size-20 rounded-xl border object-cover" />
      ) : (
        <span className="flex size-20 items-center justify-center rounded-xl border border-dashed text-xs text-muted-foreground">No photo</span>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-label="Photo file"
        data-testid="qr-item-photo"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload(file);
        }}
      />
      <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="animate-spin" /> : <ImagePlus />} {value ? "Change photo" : "Add photo"}
      </Button>
      {value && (
        <Button type="button" variant="ghost" disabled={busy} onClick={() => onChange(null)}>
          <Trash2 /> Remove
        </Button>
      )}
      {error && <p className="w-full text-xs text-destructive">{error}</p>}
    </div>
  );
}
