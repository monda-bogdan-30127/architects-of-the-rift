"use client";

import { useEffect, useRef, useState } from "react";
import { useAudio } from "@/components/audio/AudioContext";

const TRACKS = [
  "/music/track1.mp3",
  "/music/track2.mp3",
  "/music/track3.mp3",
  "/music/track4.mp3",
  "/music/track5.mp3",
  "/music/track6.mp3",
  "/music/track7.mp3",
  "/music/track8.mp3",
  "/music/track9.mp3",
  "/music/track10.mp3",
  "/music/track11.mp3",
  "/music/track12.mp3",
];

const VOLUME = 0.1;

// CLEANUP §4: nicio piesă nu se descarcă înainte să pornească sunetul. Elementul <audio> primește `src` abia când
// muzica pornește (prima interacțiune cu sunetul activ, sau dezactivarea mute-ului după ea), cu preload="none";
// piesa următoare se încarcă doar la sfârșitul celei curente. Pe mute, piesa se oprește (nu se mai descarcă în fundal).
export default function BackgroundMusic() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { isMuted } = useAudio();
  const [trackIndex, setTrackIndex] = useState(0);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [started, setStarted] = useState(false);

  // Browserul blochează redarea până la prima interacțiune.
  useEffect(() => {
    if (hasInteracted) return;
    const handleFirstInteraction = () => setHasInteracted(true);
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
