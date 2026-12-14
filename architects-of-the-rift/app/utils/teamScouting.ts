// ROSTERS_SCOUTING §2 — cartonașul de scouting al unei echipe, pe selecția de la STATS (split, competiție, stage):
//   - forma: recordul pe serii și pe jocuri, ultimele 5 serii (W/L și adversarul);
//   - victoriile pe partea albastră / roșie;
//   - campionii cei mai jucați pe fiecare rol (jocuri și winrate);
//   - titlurile (premiile „champion” din `rift-awards`).
// Jurnalul (`rift-game-log`, doar split-ul curent) are seria, adversarul și partea; arhiva split-urilor trecute are doar
// totaluri pe jucător × campion, deci acolo rămân jocurile, victoriile și campionii (fără serii, fără părți). Fără
// window: apelantul dă sursele deja trecute prin vederea sincronizată (syncedGameLog / syncedAwards). Nici AI-ul de
// draft nu citește de aici (ROSTERS_SCOUTING §4).

import type { Role } from "@/app/types/champion";
import type { AwardRecord } from "@/app/draft-engine/awardsStorage";
import {
  CAREER_SELECTION,
  CURRENT_SPLIT_SELECTION,
  LEGACY_SELECTION,
  competitionKey,
  competitionLabel,
  splitKey,
  type GameStage,
  type StatSelection,
  type StatSources,
  type StatTuple,
} from "@/app/draft-engine/gameLogStorage";
import type { SeriesState } from "./leagueBracket";

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
/** Campionul pus de comasarea „Before 20XX” pe totaluri (fără campion). */
const TOTALS_CHAMPION = "*";

export type ScoutingRecord = { wins: number; losses: number };
export type ScoutingSeries = { seriesId: string; opponentSlug: string; won: boolean };
export type ScoutingChampion = { championId: string; games: number; wins: number };
type ScoutingTitle = { label: string; year: number };

export type TeamScouting = {
  games: ScoutingRecord;
  /** Seriile terminate din jurnal (null: selecția are doar jocuri din arhivă, fără serii). */
  series: ScoutingRecord | null;
  /** Ultimele serii terminate, cea mai recentă prima. */
  lastSeries: ScoutingSeries[];
  /** Pe partea albastră / roșie (null: doar jocuri din arhivă). */
  sides: { blue: ScoutingRecord; red: ScoutingRecord } | null;
  /** Toți campionii pe rol, cei mai jucați primii (la egalitate, winrate-ul). */
  championsByRole: Record<Role, ScoutingChampion[]>;
  /** O parte din jocuri vin din arhivă (seriile și părțile lipsesc pentru ele). */
  fromArchive: boolean;
  titles: ScoutingTitle[];
};

const record = (): ScoutingRecord => ({ wins: 0, losses: 0 });
const add = (target: ScoutingRecord, won: boolean) => (won ? (target.wins += 1) : (target.losses += 1));

export function computeTeamScouting(
  sources: StatSources,
  teamSlug: string,
  selection: StatSelection,
  seriesState: SeriesState,
  awards: AwardRecord[],
  lastCount = 5,
): TeamScouting {
  const splitMatches = (key: string) =>
    selection.split === CAREER_SELECTION || key === (selection.split === CURRENT_SPLIT_SELECTION ? sources.currentSplitKey : selection.split);
  const competitionMatches = (key: string) => selection.competition === "all" || selection.competition === key;
  const stageMatches = (stage: GameStage) => selection.stage === "all" || selection.stage === stage;
  const legacy = selection.split === LEGACY_SELECTION;

  const games = record();
  const sides = { blue: record(), red: record() };
  const champions: Record<Role, Map<string, ScoutingChampion>> = Object.fromEntries(ROLES.map((role) => [role, new Map()])) as never;
  const addChampion = (role: Role, championId: string, played: number, wins: number) => {
    if (championId === TOTALS_CHAMPION || played === 0) return;
    const entry = champions[role].get(championId) ?? { championId, games: 0, wins: 0 };
    entry.games += played;
    entry.wins += wins;
    champions[role].set(championId, entry);
  };

  // Jurnalul: un joc = un (serie, număr); seriile în ordinea în care s-au jucat.
  const seenGames = new Set<string>();
  const seriesOrder: { seriesId: string; opponentSlug: string }[] = [];
  const seenSeries = new Set<string>();
  if (!legacy) {
    for (const row of sources.log) {
      if (row.teamSlug !== teamSlug) continue;
      if (!splitMatches(splitKey(row.year, row.split)) || !competitionMatches(competitionKey(row.competition)) || !stageMatches(row.stage)) continue;
      addChampion(row.role, row.championId, 1, row.result === "win" ? 1 : 0);
      const gameId = `${row.seriesId}#${row.gameNumber}`;
      if (!seenGames.has(gameId)) {
        seenGames.add(gameId);
        const won = row.result === "win";
        add(games, won);
        add(sides[row.side], won);
      }
      if (!seenSeries.has(row.seriesId)) {
        seenSeries.add(row.seriesId);
        seriesOrder.push({ seriesId: row.seriesId, opponentSlug: row.opponentTeamSlug });
      }
    }
  }
  const logGames = games.wins + games.losses;

  // Arhiva: jocurile echipei = jocurile unui rol (fiecare joc are un jucător pe fiecare rol); rolul cu cele mai multe.
  let fromArchive = false;
  if (!legacy) {
    const perRole: Record<Role, ScoutingRecord> = Object.fromEntries(ROLES.map((role) => [role, record()])) as never;
    for (const [key, split] of Object.entries(sources.archive)) {
      if (!splitMatches(key)) continue;
      for (const [compKey, competition] of Object.entries(split.competitions)) {
        if (!competitionMatches(compKey)) continue;
        for (const player of Object.values(competition.players)) {
          if (player.teamSlug !== teamSlug) continue;
          for (const [stage, byChampion] of Object.entries(player.stages) as [GameStage, Record<string, StatTuple>][]) {
            if (!stageMatches(stage)) continue;
            for (const [championId, tuple] of Object.entries(byChampion ?? {})) {
              perRole[player.role].wins += tuple[1];
              perRole[player.role].losses += tuple[0] - tuple[1];
              addChampion(player.role, championId, tuple[0], tuple[1]);
            }
          }
        }
      }
    }
    const best = ROLES.map((role) => perRole[role]).reduce((a, b) => (b.wins + b.losses > a.wins + a.losses ? b : a));
    if (best.wins + best.losses > 0) {
      fromArchive = true;
      games.wins += best.wins;
      games.losses += best.losses;
    }
  }

  // Seriile terminate (rezultatul din `rift-series-state`); seria în curs nu intră.
  const finished = seriesOrder
    .filter((entry) => seriesState[entry.seriesId])
    .map((entry) => ({ ...entry, won: seriesState[entry.seriesId].winnerTeamSlug === teamSlug }));
  const series = record();
  finished.forEach((entry) => add(series, entry.won));

  const championsByRole = Object.fromEntries(
    ROLES.map((role) => [role, [...champions[role].values()].sort((a, b) => b.games - a.games || b.wins / b.games - a.wins / a.games || a.championId.localeCompare(b.championId))]),
  ) as Record<Role, ScoutingChampion[]>;

  return {
    games,
    series: logGames > 0 ? series : null,
    lastSeries: finished.slice(-lastCount).reverse(),
    sides: logGames > 0 ? sides : null,
    championsByRole,
    fromArchive,
    titles: teamTitles(awards, teamSlug),
  };
}

const SPLIT_LABELS: Record<string, string> = { winter: "Winter", spring: "Spring", summer: "Summer" };

/** Titlurile echipei: premiul „champion” (câte unul pe jucător) o dată pe competiție × an × split, cele noi primele. */
function teamTitles(awards: AwardRecord[], teamSlug: string): ScoutingTitle[] {
  const seen = new Map<string, ScoutingTitle & { order: number }>();
  for (const award of awards) {
    if (award.award !== "champion" || award.team !== teamSlug) continue;
    const key = `${award.league.type}:${award.league.id}:${award.year}:${award.split ?? ""}`;
    if (seen.has(key)) continue;
    const name = competitionLabel(award.league);
    const split = award.league.type === "league" && award.split ? `${SPLIT_LABELS[award.split] ?? award.split} ` : "";
    seen.set(key, { label: `${name} ${split}${award.year}`, year: award.year, order: award.year * 10 + (award.split ? Object.keys(SPLIT_LABELS).indexOf(award.split) : 5) });
  }
  return [...seen.values()].sort((a, b) => b.order - a.order).map(({ label, year }) => ({ label, year }));
}

export const winrate = (wins: number, games: number) => (games > 0 ? Math.round((wins / games) * 100) : 0);
