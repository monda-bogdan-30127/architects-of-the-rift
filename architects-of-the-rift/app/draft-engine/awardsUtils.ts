import { players } from "@/app/data/players";
import { readGameLog, splitKey, type GameLogRow } from "./gameLogStorage";
import { getCurrentSplitInfo } from "@/app/utils/splitHistoryStorage";

export type AwardEntry = {
  playerId: string;
  name: string;
  team: string;       // team slug (kept for backwards compat with page.tsx)
  role: string;
  avgScore: number;
  last5: number;
  winRate: number;
  games: number;
  record: string;
  awardScore: number;
  // ── NEW fields exposed for the awards UI ────────────────────────────────
  gameMvps: number;
  kda: number;
};

/** UI_FIXES_1 §6: exportat pentru textul din Award Race („at least 4 games”). */
export const MIN_GAMES = 4;

// ── Weights for the new award score ────────────────────────────────────────
//   30% team win rate
//   30% avg score
//   20% Game MVPs
//   20% KDA ratio
const W_WINRATE = 0.30;
const W_SCORE   = 0.30;
const W_MVPS    = 0.20;
const W_KDA     = 0.20;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function average(values: number[]) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Normalize an array of values to 0..1 by dividing by the pool max.
 * If max is 0 (no data), every entry maps to 0.
 */
function normalizeAgainstMax(values: number[]): number[] {
  const max = values.reduce((m, v) => (v > m ? v : m), 0);
  if (max <= 0) return values.map(() => 0);
  return values.map((v) => clamp(v / max, 0, 1));
}

/**
 * PLAYTEST_1_FIXES §9: sezonul regulat al split-ului curent, în ligă, din jurnalul de joc. Game MVP-urile și KDA-ul
 * sunt tot din sezonul ăsta (înainte veneau din store-uri care nu se resetau la split nou).
 * §10: `competitionId` restrânge la o ligă (premiile se dau pe ligă).
 */
function readRegularSeasonRows(competitionId?: string): GameLogRow[] {
  const { year, split } = getCurrentSplitInfo();
  const current = splitKey(year, split);
  return readGameLog().filter(
    (row) =>
      row.stage === "regular" &&
      row.competition.type === "league" &&
      (!competitionId || row.competition.id === competitionId) &&
      splitKey(row.year, row.split) === current,
  );
}

/** Totalurile unui jucător, din jurnal sau din arhivă (§10: Rookie of the Year pe tot anul). */
export type AwardAggregate = {
  playerId: string;
  team: string;
  role: string;
  games: number;
  wins: number;
  scoreSum: number;
  kills: number;
  deaths: number;
  assists: number;
  gameMvps: number;
  /** Media ultimelor 5 note (doar din jurnal; altfel media). */
  last5?: number;
};

/** Scorul de premiu (30% winrate, 30% nota medie, 20% Game MVP, 20% KDA, normalizate pe pool) + bonusul de eșantion. */
export function rankAwardAggregates(aggregates: AwardAggregate[], minGames = MIN_GAMES): AwardEntry[] {
  const raw = aggregates
    .filter((entry) => entry.games >= minGames)
    .map((entry) => ({
      ...entry,
      name: players.find((p) => p.id === entry.playerId)?.name ?? entry.playerId,
      avgScore: entry.scoreSum / Math.max(1, entry.games),
      winRate: entry.wins / Math.max(1, entry.games),
      kda: (entry.kills + entry.assists) / Math.max(1, entry.deaths),
    }));
  if (raw.length === 0) return [];

  const winRates = normalizeAgainstMax(raw.map((e) => e.winRate));
  const scores   = normalizeAgainstMax(raw.map((e) => e.avgScore));
  const mvps     = normalizeAgainstMax(raw.map((e) => e.gameMvps));
  const kdas     = normalizeAgainstMax(raw.map((e) => e.kda));

  const entries: AwardEntry[] = raw.map((e, i) => {
    const composite = W_WINRATE * winRates[i] + W_SCORE * scores[i] + W_MVPS * mvps[i] + W_KDA * kdas[i];
    // Tiny sample bonus to reward sustained presence (max +0.05)
    const sampleBonus = clamp(Math.log2(e.games + 1) * 0.012, 0, 0.05);
    return {
      playerId:   e.playerId,
      name:       e.name,
      team:       e.team,
      role:       e.role,
      avgScore:   Number(e.avgScore.toFixed(2)),
      last5:      Number((e.last5 ?? e.avgScore).toFixed(2)),
      winRate:    Number((e.winRate * 100).toFixed(1)),
      games:      e.games,
      record:     `${e.wins}-${e.games - e.wins}`,
      gameMvps:   e.gameMvps,
      kda:        Number(e.kda.toFixed(2)),
      awardScore: Number((composite + sampleBonus).toFixed(4)),
    };
  });
  return entries.sort((a, b) => b.awardScore - a.awardScore);
}

function buildEntries(role?: string, options: { minGames?: number; competitionId?: string } = {}): AwardEntry[] {
  const grouped = new Map<string, GameLogRow[]>();
  for (const log of readRegularSeasonRows(options.competitionId)) {
    if (role && log.role !== role) continue;
    const list = grouped.get(log.playerId) ?? [];
    list.push(log);
    grouped.set(log.playerId, list);
  }
  const aggregates: AwardAggregate[] = [];
  for (const [playerId, rows] of grouped) {
    const player = players.find((p) => p.id === playerId);
    if (!player) continue;
    const last = rows[rows.length - 1];
    aggregates.push({
      playerId,
      team: last?.teamSlug ?? player.teamId,
      role: last?.role ?? player.role,
      games: rows.length,
      wins: rows.filter((row) => row.result === "win").length,
      scoreSum: rows.reduce((sum, row) => sum + row.score, 0),
      kills: rows.reduce((sum, row) => sum + row.kills, 0),
      deaths: rows.reduce((sum, row) => sum + row.deaths, 0),
      assists: rows.reduce((sum, row) => sum + row.assists, 0),
      gameMvps: rows.filter((row) => row.isGameMvp).length,
      last5: average(rows.slice(-5).map((row) => row.score)),
    });
  }
  return rankAwardAggregates(aggregates, options.minGames ?? MIN_GAMES);
}

/** UI_FIXES_1 §6: câte jocuri de sezon regulat a jucat echipa în split-ul curent (jocuri distincte din jurnal). */
export function getRegularSeasonTeamGames(teamSlug: string): number {
  const games = new Set<string>();
  for (const row of readRegularSeasonRows()) if (row.teamSlug === teamSlug) games.add(`${row.seriesId}:${row.gameNumber}`);
  return games.size;
}

// INTERNATIONALS §3: jurnalul are și jocurile celorlalte ligi, deci cursa la premii se face pe liga dată (a userului).
export const getMvpRace     = (competitionId?: string) => buildEntries(undefined, { competitionId }).slice(0, 3);
export const getBestTop     = (competitionId?: string) => buildEntries("top", { competitionId }).slice(0, 3);
export const getBestJungle  = (competitionId?: string) => buildEntries("jungle", { competitionId }).slice(0, 3);
export const getBestMid     = (competitionId?: string) => buildEntries("mid", { competitionId }).slice(0, 3);
export const getBestAdc     = (competitionId?: string) => buildEntries("adc", { competitionId }).slice(0, 3);
export const getBestSupport = (competitionId?: string) => buildEntries("support", { competitionId }).slice(0, 3);

/** §10.1: Season MVP (minimum 6 jocuri în sezonul regulat, ca la LEC). */
const SEASON_MVP_MIN_GAMES = 6;
export const getSeasonMvp = (competitionId: string) => buildEntries(undefined, { minGames: SEASON_MVP_MIN_GAMES, competitionId })[0] ?? null;
/** §10.1: All-Pro 1st / 2nd / 3rd Team pe rol. */
export const getAllProByRole = (role: string, competitionId: string) => buildEntries(role, { competitionId }).slice(0, 3);
/** PLAYTEST_2 C2: cifrele de sezon regulat ale tuturor jucătorilor ligii (dialogul de premii). */
export const getRegularSeasonEntries = (competitionId: string) => buildEntries(undefined, { minGames: 1, competitionId });

/** §10.1: Most Player of the Match: cele mai multe Game MVP în sezonul regulat (egalitate: scorul de premiu). */
export function getMostPlayerOfTheMatch(competitionId: string): AwardEntry | null {
  const entries = buildEntries(undefined, { minGames: 1, competitionId });
  return [...entries].sort((a, b) => b.gameMvps - a.gameMvps || b.awardScore - a.awardScore)[0] ?? null;
}
