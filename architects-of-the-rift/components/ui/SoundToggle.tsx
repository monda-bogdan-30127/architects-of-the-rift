"use client";

import { useAudio } from "@/components/audio/AudioContext";

/**
 * UI_FIXES_1 §3: fix în colțul din dreapta-sus al ferestrei (în afara containerului de 1120 px), mic și discret,
 * ca să nu acopere tabelul de roster, bara „READY!” sau atributele din draft. Iconița (SVG negru) e colorată
 * în var(--primary) printr-o mască CSS.
 */
export default function SoundToggle() {
  const { isMuted, toggleMuted } = useAudio();
  const icon = isMuted ? "/svg/volume-off.svg" : "/svg/volume-on.svg";

  return (
    <button
      type="button"
      onClick={toggleMuted}
      aria-label={isMuted ? "Turn sound on" : "Mute sound"}
      title={isMuted ? "Turn sound on" : "Mute sound"}
      style={{ position: "fixed", top: "16px", right: "16px", zIndex: 50 }}
      className="
        flex h-[40px] w-[40px] items-center justify-center
        rounded-[10px]
        border border-[var(--border-default)]
        bg-[var(--bg-elevated)]
        opacity-70 transition-opacity hover:opacity-100 active:opacity-90
      "
    >
      <span
        aria-hidden
        style={{
          width: 20,
          height: 20,
          backgroundColor: "var(--primary)",
          WebkitMaskImage: `url(${icon})`,
          maskImage: `url(${icon})`,
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
    </button>
  );
}
