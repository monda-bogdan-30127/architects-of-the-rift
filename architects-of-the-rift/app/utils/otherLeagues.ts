// INTERNATIONALS §3.1 — coada celorlalte ligi (cele în care nu joacă userul), derivată din `rift-series-state`.
// Aceleași funcții ca pentru liga userului (leagueFormats + leagueBracket), formatul curent. Coada: întâi tot sezonul
// regulat (rundă cu rundă, ligile intercalate), apoi playoff-ul, rundă cu rundă; bracket-ul unei ligi se știe abia
// după sezonul ei regulat. Fără React și fără localStorage (testabil în scripturi).

import { getLeagueFormat } from "@/app/data/leagueFormats";
import {
  buildRoundRobinSchedule,
  buildStandings,
  getCurrentPlayoffRound,
  getPlayoffChampionSlug,
  resolveBracket,
  type SeriesDefinition,
  type SeriesState,
} from "./leagueBracket";

export const LEAGUE_REGIONS = ["lck", "lpl", "lec", "lcs"] as const;

export function getOtherLeagueRegions(userRegion: string): string[] {
  const own = userRegion.toLowerCase();
  return LEAGUE_REGIONS.filter((region) => region !== own);
}

export type LeagueProgress = {
  region: string;
  regularSeasonComplete: boolean;
  /** Campioana (după Grand Final), altfel null. */
  championSlug: string | null;
  finalSeriesId: string | null;
  /** Seriile jucabile acum, în ordinea cozii. */
  pending: SeriesDefinition[];
  doneSeries: number;
  totalSeries: number;
};

export function getLeagueProgress(region: string, seriesState: SeriesState): LeagueProgress {
  const format = getLeagueFormat(region, "current");
  const schedule = buildRoundRobinSchedule(region, format.regularSeason.legs);
  const totalSeries = schedule.length + format.bracket.matches.length;
  const regularDone = schedule.filter((series) => seriesState[series.id]).length;
  if (regularDone < schedule.length) {
    return {
      region,
      regularSeasonComplete: false,
      championSlug: null,
      finalSeriesId: null,
      pending: schedule.filter((series) => !seriesState[series.id]),
      doneSeries: regularDone,
      totalSeries,
    };
  }
  const seeds = buildStandings(region, schedule, seriesState, "current").slice(0, format.bracket.teams).map((row) => row.team.slug);
  const matches = resolveBracket(region, format, seeds, seriesState);
  const round = getCurrentPlayoffRound(format, matches);
  const playoffDone = matches.filter((match) => match.result).length;
  return {
    region,
    regularSeasonComplete: true,
    championSlug: getPlayoffChampionSlug(format, matches),
    finalSeriesId: matches.find((match) => match.template.key === format.bracket.finalKey)?.series?.id ?? null,
    pending:
      round === null
        ? []
        : matches.filter((match) => match.template.round === round && match.series && !match.result).map((match) => match.series!),
    doneSeries: regularDone + playoffDone,
    totalSeries,
  };
}

export type OtherLeaguesPlan = {
  leagues: LeagueProgress[];
  /** Următoarea serie din coadă (null = toate ligile au terminat split-ul). */
  next: SeriesDefinition | null;
  doneSeries: number;
  totalSeries: number;
};

/**
 * Următoarea serie: cât timp o ligă are sezonul regulat neterminat, prima serie din cea mai mică rundă (ligile în
 * ordinea LEAGUE_REGIONS); apoi runda curentă de playoff a primei ligi care are una.
 */
export function planOtherLeagues(userRegion: string, seriesState: SeriesState): OtherLeaguesPlan {
  const leagues = getOtherLeagueRegions(userRegion).map((region) => getLeagueProgress(region, seriesState));
  const regular = leagues.filter((league) => !league.regularSeasonComplete).flatMap((league) => league.pending);
  let next: SeriesDefinition | null = null;
  if (regular.length > 0) {
    const minRound = Math.min(...regular.map((series) => series.round));
    next = regular.find((series) => series.round === minRound) ?? null;
  } else {
    next = leagues.find((league) => league.pending.length > 0)?.pending[0] ?? null;
  }
  return {
    leagues,
    next,
    doneSeries: leagues.reduce((sum, league) => sum + league.doneSeries, 0),
    totalSeries: leagues.reduce((sum, league) => sum + league.totalSeries, 0),
  };
}
