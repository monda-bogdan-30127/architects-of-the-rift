// INTERNATIONALS §2 — formatul și competiția unei serii vin din definiția ei (programul ligii sau al turneului).
// Aici: tipul și fallback-urile pentru seriile fără câmpuri explicite (salvări de dinainte de §2, scripturi).

import { teams } from "@/app/data/teams";
import type { SeriesBestOf } from "./draftTypes";
import type { Competition, GameStage } from "./gameLogStorage";

export type SeriesMeta = {
  bestOf: SeriesBestOf;
  competition: Competition;
  stage: GameStage;
};

/** Fallback: Bo5 pentru „bo5” / „playoff” în id, altfel Bo3. */
export function inferSeriesBo(seriesId: string): 3 | 5 {
  const normalized = seriesId.toLowerCase();
  if (normalized.includes("bo5") || normalized.includes("playoff")) return 5;
  return 3;
}

/** Fallback: stage-ul din id („playoff”). */
export function inferSeriesStage(seriesId: string): GameStage {
  return seriesId.toLowerCase().includes("playoff") ? "playoff" : "regular";
}

/** Fallback: liga echipei (înainte de §2, competiția venea din regiunea echipei de pe blue). */
export function inferSeriesCompetition(teamSlug: string): Competition {
  return { type: "league", id: teams.find((team) => team.slug === teamSlug)?.region.toLowerCase() ?? "unknown" };
}
