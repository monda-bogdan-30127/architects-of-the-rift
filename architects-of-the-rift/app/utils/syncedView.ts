// ROSTERS_SCOUTING §3 — vederea sincronizată a celorlalte ligi, într-un singur loc. Worker-ul termină celelalte ligi
// înaintea userului (INTERNATIONALS Partea 3); peste tot unde se arată date din ele, split-ul curent se vede doar până la
// progresul userului, cu regula din Road to (syncTargetFor / syncLeague, QUALIFICATION_RACE §5):
//   - starea seriilor fiecărei ligi străine, tăiată la ținta sincronizată;
//   - rândurile din jurnalul de joc ale split-ului curent dintr-o ligă străină: doar cele din seriile vizibile;
//   - premiile split-ului curent ale unei ligi străine: cele de sezon regulat (Season MVP, All-Pro, Most Player of the
//     Match) după sezonul regulat al userului, titlul, Finals MVP și Rookie of the Year după finala userului.
// Split-urile trecute și turneele internaționale se văd întregi (seriile turneului în curs se joacă doar când avansează
// userul). Funcții pure, fără window: apelantul citește localStorage.

import { getLeagueFormat, type LeagueFormat, type SplitFormatMode } from "@/app/data/leagueFormats";
import { INTERNATIONAL_REGIONS, type InternationalRegion } from "@/app/data/internationalFormats";
import type { AwardRecord } from "@/app/draft-engine/awardsStorage";
import type { GameLogRow } from "@/app/draft-engine/gameLogCodec";
import type { SplitName } from "./splitHistoryStorage";
import { buildRoundRobinSchedule, type SeriesDefinition, type SeriesState } from "./leagueBracket";
import { leagueProgress, syncLeague, syncTargetFor, type LeagueProgress, type SyncedLeague } from "./qualificationRace";

export type SyncedLeagueView = SyncedLeague & {
  region: InternationalRegion;
  isUser: boolean;
  format: LeagueFormat;
  schedule: SeriesDefinition[];
};

export type SyncedView = {
  userRegion: InternationalRegion;
  year: number;
  split: SplitName;
  userProgress: LeagueProgress;
  /** Fiecare ligă, la momentul arătat (liga userului: starea întreagă). */
  leagues: Record<InternationalRegion, SyncedLeagueView>;
  /** Starea tuturor seriilor, cu ligile străine tăiate la ținta sincronizată (turneele: întregi). */
  seriesState: SeriesState;
};

/**
 * Vederea sincronizată, din starea seriilor (`rift-series-state`), liga userului, split-ul curent și modul de format al
 * ligii userului (`readSplitFormatMode`; celelalte ligi joacă formatul curent, ca în Road to).
 */
export function buildSyncedView(
  seriesState: SeriesState,
  userRegion: InternationalRegion,
  year: number,
  split: SplitName,
  userFormatMode: SplitFormatMode,
): SyncedView {
  const userFormat = getLeagueFormat(userRegion, userFormatMode);
  const userSchedule = buildRoundRobinSchedule(userRegion, userFormat.regularSeason.legs);
  const userProgress = leagueProgress(userRegion, userFormat, userSchedule, seriesState);

  const leagues = {} as Record<InternationalRegion, SyncedLeagueView>;
  const hidden = new Set<string>();
  for (const region of INTERNATIONAL_REGIONS) {
    const isUser = region === userRegion;
    const format = isUser ? userFormat : getLeagueFormat(region);
    const schedule = isUser ? userSchedule : buildRoundRobinSchedule(region, format.regularSeason.legs);
    const synced = isUser
      ? { seriesState, progress: userProgress }
      : syncLeague(region, format, schedule, seriesState, syncTargetFor(userProgress, schedule, format));
    leagues[region] = { ...synced, region, isUser, format, schedule };
    if (!isUser) {
      // Seriile ligii (sezon regulat + playoff, după prefixul regiunii) care există, dar nu sunt în vederea ei.
      for (const id of Object.keys(seriesState)) if (isLeagueSeriesOf(id, region) && !synced.seriesState[id]) hidden.add(id);
    }
  }
  const visibleState: SeriesState = {};
  for (const [id, result] of Object.entries(seriesState)) if (!hidden.has(id)) visibleState[id] = result;
  return { userRegion, year, split, userProgress, leagues, seriesState: visibleState };
}

/** Seriile de ligă au id-ul „<regiune>-…” (sezon regulat și playoff); cele de turneu încep cu id-ul turneului. */
function isLeagueSeriesOf(seriesId: string, region: string) {
  return seriesId.startsWith(`${region}-`);
}

const isForeignCurrentLeague = (view: SyncedView, competition: { type: string; id: string }, year: number, split: SplitName | null) =>
  competition.type === "league" && competition.id !== view.userRegion && year === view.year && split === view.split;

/** Rândurile din jurnal, fără cele din seriile ligilor străine pe care userul nu le-a „ajuns” încă. */
export function syncedGameLog(rows: GameLogRow[], view: SyncedView): GameLogRow[] {
  return rows.filter((row) => {
    if (!isForeignCurrentLeague(view, row.competition, row.year, row.split)) return true;
    return Boolean(view.leagues[row.competition.id as InternationalRegion]?.seriesState[row.seriesId]);
  });
}

const REGULAR_SEASON_AWARDS = new Set(["season_mvp", "all_pro_1", "all_pro_2", "all_pro_3", "most_potm"]);

/** Premiile, fără cele ale split-ului curent din ligile străine pe care userul nu le-a atins încă. */
export function syncedAwards(awards: AwardRecord[], view: SyncedView): AwardRecord[] {
  const userPastRegular = view.userProgress.stage !== "regular";
  const userDone = view.userProgress.stage === "done";
  return awards.filter((award) => {
    if (award.league.type !== "league" || award.league.id === view.userRegion || award.year !== view.year) return true;
    // Rookie of the Year (pe an, split null): după finala userului, ca titlul.
    if (award.split !== null && award.split !== view.split) return true;
    if (award.split === null) return userDone;
    return REGULAR_SEASON_AWARDS.has(award.award) ? userPastRegular : userDone;
  });
}
