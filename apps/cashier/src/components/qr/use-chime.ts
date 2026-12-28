"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const PREF = "kgc:qr-sound";
const PREF_EVENT = "kgc-qr-sound";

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
function setSound(on: boolean) {
  try {
    localStorage.setItem(PREF, on ? "on" : "off");
  } catch {}
  window.dispatchEvent(new Event(PREF_EVENT));
}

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
 * The new-order sound, and whether it is on for this device. Browsers play sound only after a tap
 * on the page: until then `unlocked` is false and `ring` stays silent.
 */
export function useChime() {
  const on = useSyncExternalStore(subscribe, soundOn, () => true);
  const audio = useRef<AudioContext | null>(null);
  const [unlocked, setUnlocked] = useState(false);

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

  const ring = useCallback(() => {
    if (audio.current?.state === "running") chime(audio.current);
  }, []);
  return { on, setOn: setSound, unlocked, ring };
}
