"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Bell, BellOff } from "lucide-react";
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
 * Rings every few seconds while orders wait to be accepted (`waiting`), with the tab's title
 * flashing, and once when one can be delivered because the other sections are done (`ready`). Browsers play sound only after a tap on the page, so
 * until then a bar over the page asks for one.
 */
export function OrderSound({ waiting, ready }: { waiting: string[]; ready: string[] }) {
  const on = useSyncExternalStore(subscribe, soundOn, () => true);
  const audio = useRef<AudioContext | null>(null);
  const known = useRef<Set<string> | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  // Give a browser that already allows sound the time to say so.
  const [asked, setAsked] = useState(false);
  // Prefixed, so an order that was new here and is now ready rings again.
  const joined = [...waiting.map((k) => `n:${k}`), ...ready.map((k) => `r:${k}`)].join(" ");
  const count = waiting.length;
  const repeat = count > 0;

  useEffect(() => {
    const unlock = () => {
      try {
        audio.current ??= new AudioContext();
        void audio.current.resume().then(() => setUnlocked(audio.current?.state === "running"));
      } catch {}
    };
    // Allowed at once when the browser already trusts this site with sound.
    unlock();
    const ask = setTimeout(() => setAsked(true), 800);
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      clearTimeout(ask);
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

  useEffect(() => {
    if (count === 0) return;
    const title = document.title;
    let flip = false;
    const timer = setInterval(() => {
      flip = !flip;
      document.title = flip ? `(${count}) NEW ORDER` : title;
    }, 1000);
    return () => {
      clearInterval(timer);
      document.title = title;
    };
  }, [count]);

  return (
    <>
      <Button
        size="lg"
        variant="outline"
        className={on ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-red-300 bg-red-50 text-red-700"}
        aria-pressed={on}
        aria-label={on ? "Sound on" : "Sound off"}
        onClick={() => {
          localStorage.setItem(PREF, on ? "off" : "on");
          window.dispatchEvent(new Event(PREF_EVENT));
        }}
        data-testid="qr-sound"
      >
        {on ? <Bell /> : <BellOff />} <span className="hidden sm:inline">{on ? "Sound on" : "Sound off"}</span>
      </Button>
      {/* Floats, so it goes with the first tap without moving the buttons under the finger. */}
      {on && asked && !unlocked && (
        <button
          type="button"
          className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-xl items-center justify-center gap-2 rounded-lg border-2 border-amber-400 bg-amber-100 px-4 py-4 text-lg font-bold text-amber-900 shadow-xl"
          data-testid="qr-sound-ask"
        >
          <Bell className="size-6" /> Tap here to turn on the new-order sound
        </button>
      )}
    </>
  );
}
