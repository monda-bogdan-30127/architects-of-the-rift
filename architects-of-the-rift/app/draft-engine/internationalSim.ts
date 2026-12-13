// INTERNATIONALS §5.1 pct. 4 / §5.2 — simularea unui turneu internațional, serie cu serie, când userul nu joacă (nu
// s-a calificat sau a fost eliminat). Rulează în worker, peste localStorage-ul în memorie, ca simularea celorlalte
// ligi (app/workers/otherLeagues.worker.ts); tragerile la sorți se refac din rezultate (deterministe), deci worker-ul
// nu scrie înregistrarea turneului, doar seriile.

import type { InternationalId } from "@/app/data/internationalFormats";
import { INTERNATIONAL_SERIES_COUNT } from "@/app/data/internationalFormats";
import { getSeriesMeta, type SeriesState } from "@/app/utils/leagueBracket";
import { getPlayableSeries, resolveInternational, type InternationalSeries } from "@/app/utils/internationalBracket";
import { readInternationalRecord } from "@/app/utils/internationalStorage";
import { safeSetItem, readStorageItem } from "@/app/utils/safeStorage";
import { simulateAiVsAiSeries } from "./aiSeriesSimulator";
import { createInitialSeries } from "./draftEngine";
import type { DraftSave } from "./draftTypes";
import { SERIES_STATE_KEY } from "./workerWrites";

function readSeriesState(): SeriesState {
  try {
    return JSON.parse(readStorageItem(SERIES_STATE_KEY) ?? "{}") as SeriesState;
  } catch {
    return {};
  }
}

export type InternationalProgress = { doneSeries: number; totalSeries: number };

/** Seriile jucate din turneu (progresul de pe ecranul „Preparing”). */
export function getInternationalProgress(id: InternationalId, year: number, seriesState: SeriesState): InternationalProgress {
  const prefix = `${id}-${year}-`;
  return {
    doneSeries: Object.keys(seriesState).filter((seriesId) => seriesId.startsWith(prefix)).length,
    totalSeries: INTERNATIONAL_SERIES_COUNT[id],
  };
}

/**
 * Simulează următoarea serie a turneului. null = turneul s-a terminat. O serie a echipei userului nu se simulează
 * aici (userul o joacă): dacă e următoarea, e o eroare de flux. `saved` = rezultatul s-a salvat.
 */
export function simulateNextInternationalSeries(
  id: InternationalId,
  year: number,
  save: DraftSave | null,
  userTeamSlug: string,
): { series: InternationalSeries; games: number; saved: boolean } | null {
  const record = readInternationalRecord(id, year);
  if (!record) throw new Error(`[international] ${id} ${year} has no saved state`);
  const seriesState = readSeriesState();
  const { view } = resolveInternational(record.state, seriesState);
  const next = getPlayableSeries(view, seriesState)[0];
  if (!next) return null;
  if (next.leftTeamSlug === userTeamSlug || next.rightTeamSlug === userTeamSlug) {
    throw new Error(`[international] ${next.id} is the user's series and cannot be simulated in the background`);
  }
  const { series, result } = simulateAiVsAiSeries(createInitialSeries(next.id, "__ai__", getSeriesMeta(next)), save);
  if (!result) throw new Error(`[international] series ${next.id} ended without a result`);
  // saved = false: memoria e plină (STORAGE_SAFETY §1); apelantul se oprește.
  const saved = safeSetItem(SERIES_STATE_KEY, JSON.stringify({ ...readSeriesState(), [next.id]: result }));
  return { series: next, games: series.games.filter((game) => game.completed).length, saved };
}
