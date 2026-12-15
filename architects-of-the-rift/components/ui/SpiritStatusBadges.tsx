"use client";

// SPIRIT_VOLATILITY §9 — pe cardul jucătorului userului (Rosters, draft): un indicator mic pentru Slump și pentru oboseala
// High. Nimic în rest (Low / Medium nu se arată pe card, ci în SPIRIT LOG).

import { useSyncExternalStore } from "react";
import { getFatigueLevel, getSpiritStatus, readSpiritLoad } from "@/app/draft-engine/playerSpiritStorage";
import InfoTip from "@/components/ui/InfoTip";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener("rift-spirit-updated", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("rift-spirit-updated", onChange);
  };
}

/** „slump|high” ca șir (snapshot stabil pentru useSyncExternalStore). */
function readFlags(playerId: string): string {
  const slump = getSpiritStatus(playerId).slumpRemaining > 0;
  const high = getFatigueLevel(readSpiritLoad(playerId)) === "High";
  return `${slump ? "slump" : ""}|${high ? "high" : ""}`;
}

const chip = (compact: boolean): React.CSSProperties => ({
  fontSize: compact ? 9 : 11,
  fontFamily: '"Spiegel", sans-serif',
  fontWeight: 700,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  whiteSpace: "nowrap",
});

export default function SpiritStatusBadges({ playerId, compact = false }: { playerId: string; compact?: boolean }) {
  const flags = useSyncExternalStore(subscribe, () => readFlags(playerId), () => "|");
  const [slump, high] = flags.split("|").map(Boolean);
  if (!slump && !high) return null;
  return (
    <span data-spirit-status style={{ display: "inline-flex", alignItems: "center", gap: compact ? 4 : 8 }}>
      {slump && (
        <InfoTip term="slump">
          <span style={{ ...chip(compact), color: "var(--danger)" }}>{compact ? "· Slump" : "Slump"}</span>
        </InfoTip>
      )}
      {high && (
        <InfoTip term="fatigue">
          <span style={{ ...chip(compact), color: "var(--warning)" }}>{compact ? "· Tired" : "Fatigue: High"}</span>
        </InfoTip>
      )}
    </span>
  );
}
