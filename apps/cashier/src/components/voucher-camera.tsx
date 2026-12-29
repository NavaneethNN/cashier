"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Loader2, RotateCcw, Check, X } from "lucide-react";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { captureSize, PHOTO_QUALITY } from "@kg/core/vouchers";

type Shot = { blob: Blob; url: string; width: number; height: number };

/**
 * The app's own camera screen for a voucher photo. It opens the device camera
 * (the back camera on a phone) and takes a picture from the live view: there
 * is deliberately no file picker or gallery, so only a photo taken now can be
 * sent. The photo is uploaded on "Use photo" and its id handed to `onDone`.
 */
export function VoucherCamera({
  open,
  onOpenChange,
  onDone,
  title = "Photo of the voucher",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (photoId: string) => void;
  title?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [uploading, setUploading] = useState(false);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setReady(false);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser can't open the camera. Use Chrome or Safari on your phone.");
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      stream.current = s;
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => {});
      }
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Camera access is blocked. Allow the camera for this site in your browser settings, then try again."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "No camera was found on this device."
            : "The camera could not be opened. Close other apps using it and try again.",
      );
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    // Wait a frame so the dialog's video element exists.
    const t = setTimeout(start, 0);
    return () => {
      clearTimeout(t);
      stop();
    };
  }, [open, start, stop]);

  useEffect(
    () => () => {
      if (shot) URL.revokeObjectURL(shot.url);
    },
    [shot],
  );

  const take = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const size = captureSize(v.videoWidth, v.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext("2d")?.drawImage(v, 0, 0, size.width, size.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return setError("The photo could not be taken. Try again.");
        setShot({ blob, url: URL.createObjectURL(blob), ...size });
        stop();
      },
      "image/jpeg",
      PHOTO_QUALITY,
    );
  };

  const retake = () => {
    setShot(null);
    start();
  };

  const use = async () => {
    if (!shot) return;
    setUploading(true);
    setError(null);
    try {
      const res = await fetch("/api/cash/voucher-photos", {
        method: "POST",
        headers: { "Content-Type": "image/jpeg", "X-Photo-Width": String(shot.width), "X-Photo-Height": String(shot.height) },
        body: shot.blob,
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !body.id) throw new Error(body.error ?? "The photo could not be sent. Try again.");
      onDone(body.id);
      setShot(null);
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Could not reach the server. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  };

  const close = (next: boolean) => {
    if (uploading) return;
    if (!next) setShot(null);
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg" data-testid="voucher-camera">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Hold the voucher flat in good light so the amount and number can be read.</DialogDescription>
        </DialogHeader>
        <div className="relative overflow-hidden rounded-xl bg-black" style={{ aspectRatio: "4 / 3" }}>
          {shot ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shot.url} alt="The voucher photo you took" className="size-full object-contain" />
          ) : (
            <video
              ref={video}
              playsInline
              muted
              autoPlay
              onLoadedMetadata={() => setReady(true)}
              className="size-full object-contain"
              data-testid="voucher-camera-video"
            />
          )}
          {!shot && !ready && !error && (
            <span className="absolute inset-0 flex items-center justify-center text-sm text-white/80">
              <Loader2 className="mr-2 size-4 animate-spin" /> Opening the camera…
            </span>
          )}
        </div>
        {error && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" data-testid="voucher-camera-error">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {shot ? (
            <>
              <Button variant="outline" size="lg" className="h-12" onClick={retake} disabled={uploading}>
                <RotateCcw /> Retake
              </Button>
              <Button size="lg" className="h-12" onClick={use} disabled={uploading} data-testid="voucher-camera-use">
                {uploading ? <Loader2 className="animate-spin" /> : <Check />} Use photo
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="lg" className="h-12" onClick={() => close(false)}>
                <X /> Cancel
              </Button>
              {error ? (
                <Button size="lg" className="h-12" onClick={start}>
                  <RotateCcw /> Try again
                </Button>
              ) : (
                <Button size="lg" className="h-12" onClick={take} disabled={!ready} data-testid="voucher-camera-take">
                  <Camera /> Take photo
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
