"use client";

import { useState, type CSSProperties } from "react";

type Props = {
  src?: string;
  name: string;
  /** Styles for the <img>; the placeholder fills the same box. */
  style?: CSSProperties;
  className?: string;
  /** Font size of the initials in the placeholder. */
  initialsSize?: number;
};

/** "FUN k3y" → "FK", "Zest" → "ZE". */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase();
}

/**
 * Player photo with a neutral fallback: when the file is missing (or no path is set),
 * shows the player's initials on a dark background instead of a broken image.
 */
export default function PlayerPortrait({ src, name, style, className, initialsSize = 20 }: Props) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = !src || failedSrc === src;

  if (failed) {
    return (
      <div
        className={className}
        aria-label={name}
        role="img"
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(180deg, #1c2230 0%, #10141c 100%)",
          color: "rgba(255,255,255,0.35)",
          fontFamily: "Beaufort, serif",
          fontWeight: 700,
          fontSize: initialsSize,
          letterSpacing: "0.06em",
          userSelect: "none",
        }}
      >
        {initials(name)}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      // An image can fail before hydration attaches onError; catch that case on mount.
      ref={(img) => {
        if (img && img.complete && img.naturalWidth === 0) setFailedSrc(src);
      }}
      src={src}
      alt={name}
      className={className}
      style={style}
      onError={() => setFailedSrc(src)}
    />
  );
}
