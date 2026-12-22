// INTERNATIONALS §2 — formatul și competiția unei serii vin din definiția ei (programul ligii sau al turneului).
// Aici: tipul și fallback-urile pentru seriile fără câmpuri explicite (salvări de dinainte de §2, scripturi).

import { getTeams } from "@/app/data/teamRegistry";
import type { SeriesBestOf } from "./draftTypes";
import type { Competition, GameStage } from "./gameLogStorage";

export type SeriesMeta = {
  bestOf: SeriesBestOf;
  competition: Competition;
  stage: GameStage;
};

/** INTERNATIONALS §5: turneul din id-ul unei serii internaționale (`msi-2027-bracket-…`), altfel null. */
export function getInternationalIdFromSeriesId(seriesId: string): "first-stand" | "msi" | "worlds" | null {
  const match = /^(first-stand|msi|worlds)-\d{4}-/.exec(seriesId.toLowerCase());
  return match ? (match[1] as "first-stand" | "msi" | "worlds") : null;
}

/**
 * Fallback: Bo5 pentru „bo5” / „playoff” în id, altfel Bo3. Seriile internaționale în afara Swiss-ului sunt Bo5; la
 * Swiss formatul (Bo1 / Bo3) vine doar din definiție.
 */
export function inferSeriesBo(seriesId: string): 3 | 5 {
  const normalized = seriesId.toLowerCase();
  if (normalized.includes("bo5") || normalized.includes("playoff")) return 5;
  if (getInternationalIdFromSeriesId(normalized) && !normalized.includes("-swiss-")) return 5;
  return 3;
}

/** Fallback: stage-ul din id („playoff”; la internaționale, knockout-ul și bracket-ul). */
export function inferSeriesStage(seriesId: string): GameStage {
  const normalized = seriesId.toLowerCase();
  if (getInternationalIdFromSeriesId(normalized)) return /-(knockout|bracket)-/.test(normalized) ? "playoff" : "regular";
  return normalized.includes("playoff") ? "playoff" : "regular";
}

/** Fallback: turneul din id sau liga echipei (înainte de §2, competiția venea din regiunea echipei de pe blue). */
export function inferSeriesCompetition(teamSlug: string, seriesId?: string): Competition {
  const international = seriesId ? getInternationalIdFromSeriesId(seriesId) : null;
  if (international) return { type: "international", id: international };
  return { type: "league", id: getTeams().find((team) => team.slug === teamSlug)?.region.toLowerCase() ?? "unknown" };
}
