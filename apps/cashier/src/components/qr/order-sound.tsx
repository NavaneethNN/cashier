"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@kg/ui/button";

const PREF = "kgc:qr-sound";
const PREF_EVENT = "kgc-qr-sound";
const REPEAT_MS = 8_000;

function subscribe(onChange: () => void) {
  window.addEventListener(PREF_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(PREF_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
const soundOn = () => {
  try {
    return localStorage.getItem(PREF) !== "off";
  } catch {
    return true;
  }
};

/** Two rising notes. */
function chime(ctx: AudioContext) {
  [880, 1174.7].forEach((frequency, i) => {
    const at = ctx.currentTime + i * 0.18;
    const tone = ctx.createOscillator();
    const volume = ctx.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    tone.connect(volume).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + 0.4);
  });
}

/**
 * Rings when something new is waiting (`keys`) and, with `repeat`, every few seconds until nothing
 * is; the tab's title flashes meanwhile. Browsers play sound only after a tap on the page, so
 * until then the button says so.
 */
export function OrderSound({ keys, what, repeat = false }: { keys: string[]; what: string; repeat?: boolean }) {
  const on = useSyncExternalStore(subscribe, soundOn, () => true);
  const audio = useRef<AudioContext | null>(null);
  const known = useRef<Set<string> | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const joined = keys.join(" ");

  useEffect(() => {
    const unlock = () => {
      try {
        audio.current ??= new AudioContext();
        void audio.current.resume().then(() => setUnlocked(audio.current?.state === "running"));
      } catch {}
    };
    // Allowed at once when the browser already trusts this site with sound.
    unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      void audio.current?.close();
      audio.current = null;
    };
  }, []);

  useEffect(() => {
    const now = joined ? joined.split(" ") : [];
    const fresh = known.current !== null && now.some((k) => !known.current!.has(k));
    known.current = new Set(now);
    if (!on || !unlocked || now.length === 0) return;
    const ring = () => audio.current?.state === "running" && chime(audio.current);
    if (fresh || repeat) ring();
    if (!repeat) return;
    const timer = setInterval(ring, REPEAT_MS);
    return () => clearInterval(timer);
  }, [joined, on, unlocked, repeat]);

  const count = keys.length;
  useEffect(() => {
    if (!repeat || count === 0) return;
    const title = document.title;
    let flip = false;
    const timer = setInterval(() => {
      flip = !flip;
      document.title = flip ? `(${count}) ${what}` : title;
    }, 1000);
    return () => {
      clearInterval(timer);
      document.title = title;
    };
  }, [count, what, repeat]);

  return (
    <Button
      variant="outline"
      aria-pressed={on}
      onClick={() => {
        localStorage.setItem(PREF, on ? "off" : "on");
        window.dispatchEvent(new Event(PREF_EVENT));
      }}
      data-testid="qr-sound"
    >
      {on ? <Volume2 /> : <VolumeX />} {!on ? "Sound off" : unlocked ? "Sound on" : "Tap for sound"}
    </Button>
  );
}
