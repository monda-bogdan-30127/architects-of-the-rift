// BeAwareDialog — helper-ele pentru avertismentele de Spirit dinaintea unei serii (jucătorii cu Spirit sub prag și
// recomandarea). UI_FIXES_1 §2.5: dialogul separat „Be Aware!” a ieșit; avertismentele apar în EnterSeriesDialog.

"use client";

import { getSpiritLabelConfig } from "@/app/draft-engine/playerSpiritStorage";

export type BeAwareEntry = {
  playerId: string;
  playerName: string;
  spirit: number;
  recommendation: string;
};

export const BE_AWARE_THRESHOLD = 45;

// ─── Recommendation builder ─────────────────────────────────────────────────
//
// Given a player's situation (spirit value + label), return a short
// actionable suggestion.  Kept simple and deterministic on purpose — these
// are quick hints, not deep analysis.

export function buildRecommendation(spirit: number): string {
  const label = getSpiritLabelConfig(spirit).label;
  switch (label) {
    case "On Edge":
      return "Lock in their signature picks — bench is an option";
    case "Unhappy":
      return "Draft comfort champions to rebuild morale";
    case "Frustrated":
      return "Avoid forcing off-comfort picks this series";
    default:
      // Should never reach here under threshold, but keep a friendly fallback.
      return "Watch their pool carefully";
  }
}
