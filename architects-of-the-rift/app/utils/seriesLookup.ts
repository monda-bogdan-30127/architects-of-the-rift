import { readStorageItem } from "@/app/utils/safeStorage";
// INTERNATIONALS §2 / §5 — definiția unei serii după id, când pagina de draft nu are seria activă salvată
// (`rift-active-series-draft` lipsă sau a altei serii): formatul, competiția și stage-ul vin din definiție (starea
// turneului sau programul ligii), nu din id. Un meci Swiss e Bo1 sau Bo3 după scor, ceea ce id-ul nu spune.

import { getLeagueFormat } from "@/app/data/leagueFormats";
import { getInternationalIdFromSeriesId, type SeriesMeta } from "@/app/draft-engine/seriesMeta";
import { readSplitFormatMode } from "@/app/draft-engine/storageMigration";
import { buildRoundRobinSchedule, buildStandings, getSeriesMeta, resolveBracket, type SeriesDefinition, type SeriesState } from "./leagueBracket";
import { resolveInternational } from "./internationalBracket";
import { readInternationalRecord } from "./internationalStorage";
import { getCurrentSplit } from "./splitHistoryStorage";

function readSeriesState(): SeriesState {
  try {
    return JSON.parse(readStorageItem("rift-series-state") ?? "{}") as SeriesState;
  } catch {
    return {};
  }
}

export function findSeriesDefinition(seriesId: string): SeriesDefinition | null {
  if (typeof window === "undefined") return null;
  const seriesState = readSeriesState();
  const international = getInternationalIdFromSeriesId(seriesId);
  if (international) {
    const year = Number(seriesId.slice(international.length + 1, international.length + 5));
    const record = readInternationalRecord(international, year);
    if (!record) return null;
    return resolveInternational(record.state, seriesState).view.series.find((series) => series.id === seriesId) ?? null;
  }
  const region = seriesId.split("-")[0];
  const mode = readSplitFormatMode(getCurrentSplit());
  const format = getLeagueFormat(region, mode);
  const schedule = buildRoundRobinSchedule(region, format.regularSeason.legs);
  const regular = schedule.find((series) => series.id === seriesId);
  if (regular) return regular;
  if (!schedule.every((series) => seriesState[series.id])) return null;
  const seeds = buildStandings(region, schedule, seriesState, mode).slice(0, format.bracket.teams).map((row) => row.team.slug);
  return resolveBracket(region, format, seeds, seriesState).find((match) => match.series?.id === seriesId)?.series ?? null;
}

/** Formatul, competiția și stage-ul seriei din definiție; undefined = definiția nu se găsește (fallback din id). */
export function findSeriesMeta(seriesId: string): SeriesMeta | undefined {
  const definition = findSeriesDefinition(seriesId);
  return definition ? getSeriesMeta(definition) : undefined;
}
