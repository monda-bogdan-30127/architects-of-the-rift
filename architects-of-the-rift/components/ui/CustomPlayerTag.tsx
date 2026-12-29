// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.3 — eticheta „CUSTOM” a unui jucător creat în Player Creator (Build Your Roster,
// Rosters; editorul de ligă are eticheta lui, în stilul cardurilor de acolo).

import type { CSSProperties } from "react";

export default function CustomPlayerTag({ style }: { style?: CSSProperties }) {
  return (
    <span
      title="Created in Player Creator"
      data-custom-tag
      style={{
        padding: "1px 5px",
        borderRadius: 3,
        fontSize: 8,
        fontWeight: 800,
        letterSpacing: "0.08em",
        color: "var(--primary)",
        border: "1px solid color-mix(in srgb, var(--primary) 45%, transparent)",
        verticalAlign: "middle",
        ...style,
      }}
    >
      CUSTOM
    </span>
  );
}
