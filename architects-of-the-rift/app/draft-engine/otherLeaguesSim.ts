// INTERNATIONALS §3 — simularea celorlalte ligi, pas cu pas: următoarea serie din coadă (app/utils/otherLeagues.ts),
// simulată exact ca un SIMULATE din program, apoi premiile ligii când se termină sezonul ei regulat sau finala.
// Rulează în worker, peste localStorage-ul în memorie (app/workers/otherLeagues.worker.ts); fără React.

import { getTeams } from "@/app/data/teamRegistry";
import { getSeriesMeta, type SeriesDefinition, type SeriesState } from "@/app/utils/leagueBracket";
import { getLeagueProgress, planOtherLeagues, type LeagueProgress } from "@/app/utils/otherLeagues";
import { getCurrentSplitInfo } from "@/app/utils/splitHistoryStorage";
import { getTeamFinalsMvpCandidate } from "@/app/utils/playoffUtils";
import { simulateAiVsAiSeries } from "./aiSeriesSimulator";
import { recordRegularSeasonAwards, recordSplitEndAwards } from "./awardsStorage";
import { createInitialSeries } from "./draftEngine";
import type { DraftSave } from "./draftTypes";
import { safeSetItem, readStorageItem } from "@/app/utils/safeStorage";
import { SERIES_STATE_KEY } from "./workerWrites";

function readSeriesState(): SeriesState {
  try {
    return JSON.parse(readStorageItem(SERIES_STATE_KEY) ?? "{}") as SeriesState;
  } catch {
    return {};
  }
}

/** Premiile unei ligi la sfârșitul sezonului regulat și după finală (idempotente: se pot chema oricând din nou). */
function recordLeagueMilestoneAwards(league: LeagueProgress, save: DraftSave | null) {
  if (!league.regularSeasonComplete) return;
  const competition = { type: "league" as const, id: league.region };
  const { year, split } = getCurrentSplitInfo();
  recordRegularSeasonAwards(competition, year, split);
  if (!league.championSlug) return;
  const team = getTeams().find((entry) => entry.slug === league.championSlug);
  if (!team) return;
  const finalsMvp = getTeamFinalsMvpCandidate(team.slug, team.name, league.finalSeriesId ?? undefined);
  recordSplitEndAwards({
    league: competition,
    year,
    split,
    championTeamSlug: team.slug,
    rosterPlayerIds: Object.values(save?.updatedTeamRosters?.[team.id] ?? {}),
    finalsMvpPlayerId: finalsMvp?.playerId ?? null,
  });
}

/** Premiile ligilor deja ajunse la o etapă (la pornire: o reîncărcare poate fi venit între serie și premii). */
export function catchUpOtherLeagueAwards(userRegion: string, save: DraftSave | null) {
  for (const league of planOtherLeagues(userRegion, readSeriesState()).leagues) recordLeagueMilestoneAwards(league, save);
}

export type OtherLeagueStep = {
  series: SeriesDefinition;
  games: number;
  /** Liga seriei și-a terminat sezonul regulat sau playoff-ul cu seria asta. */
  milestone: boolean;
};

/** Simulează următoarea serie din coadă. null = toate celelalte ligi au terminat split-ul. */
export function simulateNextOtherLeagueSeries(userRegion: string, save: DraftSave | null): OtherLeagueStep | null {
  const plan = planOtherLeagues(userRegion, readSeriesState());
  const definition = plan.next;
  if (!definition) return null;

  const { series, result } = simulateAiVsAiSeries(createInitialSeries(definition.id, "__ai__", getSeriesMeta(definition)), save);
  if (!result) throw new Error(`[other leagues] series ${definition.id} ended without a result`);
  safeSetItem(SERIES_STATE_KEY, JSON.stringify({ ...readSeriesState(), [definition.id]: result }));

  const after = getLeagueProgress(definition.region, readSeriesState());
  const milestone =
    (definition.stage === "regular" && after.regularSeasonComplete) || (definition.stage === "playoff" && after.championSlug !== null);
  if (milestone) recordLeagueMilestoneAwards(after, save);
  return { series: definition, games: series.games.filter((game) => game.completed).length, milestone };
}
