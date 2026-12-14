"use client";

import { useEffect, useRef, useState } from "react";
import { useAudio } from "@/components/audio/AudioContext";

const TRACKS = [
  "/music/track1.ogg",
  "/music/track2.ogg",
  "/music/track3.ogg",
  "/music/track4.ogg",
  "/music/track5.ogg",
  "/music/track6.ogg",
  "/music/track7.ogg",
  "/music/track8.ogg",
  "/music/track9.ogg",
  "/music/track10.ogg",
  "/music/track11.ogg",
  "/music/track12.ogg",
];

const VOLUME = 0.1;
/** Piesele sunt Opus în Ogg (64 kbps). Unde browserul nu le poate reda, muzica nu pornește deloc, fără erori. */
const TRACK_TYPE = "audio/ogg; codecs=opus";

// CLEANUP §4: nicio piesă nu se descarcă înainte să pornească sunetul. Elementul <audio> primește `src` abia când
// muzica pornește (prima interacțiune cu sunetul activ, sau dezactivarea mute-ului după ea), cu preload="none";
// piesa următoare se încarcă doar când îi vine rândul (la sfârșitul celei curente). Pe mute, piesa se oprește (nu se mai
// descarcă în fundal).
export default function BackgroundMusic() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { isMuted } = useAudio();
  const [trackIndex, setTrackIndex] = useState(0);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [started, setStarted] = useState(false);

  // Browserul blochează redarea până la prima interacțiune.
  useEffect(() => {
    if (hasInteracted) return;
    const handleFirstInteraction = () => {
      // Fără suport pentru Opus / Ogg, muzica rămâne oprită (nicio descărcare, nicio eroare).
      if (!audioRef.current?.canPlayType(TRACK_TYPE)) return;
      setHasInteracted(true);
    };
    window.addEventListener("pointerdown", handleFirstInteraction, { once: true });
    window.addEventListener("keydown", handleFirstInteraction, { once: true });
    return () => {
      window.removeEventListener("pointerdown", handleFirstInteraction);
      window.removeEventListener("keydown", handleFirstInteraction);
    };
  }, [hasInteracted]);

  // Pornește o singură dată, la prima interacțiune cu sunetul activ (ajustare în render, fără efect în plus).
  if (hasInteracted && !isMuted && !started) setStarted(true);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !started) return;
    audio.volume = VOLUME;
    if (isMuted) {
      audio.pause();
      return;
    }
    audio.play().catch(() => {
      // redarea poate fi refuzată (de exemplu fără interacțiune); se reia la următoarea schimbare
    });
  }, [started, isMuted, trackIndex]);

  return (
    <audio
      ref={audioRef}
      src={started ? TRACKS[trackIndex] : undefined}
      preload="none"
      onEnded={() => setTrackIndex((current) => (current + 1) % TRACKS.length)}
    />
  );
}
