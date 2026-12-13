// PLAYTEST_1_FIXES §9 — jurnalul de joc (`rift-game-log`) și arhiva pe split (`rift-split-archive`).
//
// Un rând pe jucător și joc, scris de simulare (user și AI vs AI). Tot ce se afișează din statistici (Roster → STATS,
// premiile de sezon, Finals MVP) se calculează de aici. La Continue după Grand Final, jurnalul split-ului se agregă în
// arhivă (pe competiție × stage × jucător × campion), apoi se golește: localStorage nu crește cu jocurile brute.
//
// Competiția (`league` + regiunea acum; `international` + id-ul turneului mai târziu) e în fiecare rând și în arhivă,
// ca turneele internaționale să apară separat de ligă fără migrare.
//
// `rift-player-history` rămâne separat: e memoria jucătorului (intră în simulare) și nu se resetează la split nou.
// Store-urile vechi (`rift-player-season-stats`, `rift-player-kda-stats`, numărul de Game MVP din
// `rift-player-mvp-stats`) se păstrează o singură dată ca „Legacy” (`rift-legacy-stats`), apoi se șterg.
//
// Doar scriere din simulare: nimic de aici nu intră înapoi în draft sau în meci.
//
// Formatul compact al jurnalului (v2): rândurile sunt array-uri de numere, iar textele (jucător, echipă, campion,
// serie, competiție) sunt indecși în dicționarele jurnalului. ~50 de octeți pe rând în loc de ~330. Jurnalul vechi
// (array de obiecte, 9204ec7) se citește în continuare și se rescrie compact la următorul joc.

import type { Role } from "@/app/types/champion";
import type { PlayerHistoryStatLine } from "./playerHistoryTypes";
import { normalizePlayerHistoryStore } from "./playerHistoryCodec";
import type { SplitName } from "@/app/utils/splitHistoryStorage";
import { safeSetItem, readStorageItem, safeRemoveItem } from "@/app/utils/safeStorage";

export const GAME_LOG_KEY = "rift-game-log";
export const SPLIT_ARCHIVE_KEY = "rift-split-archive";
export const LEGACY_STATS_KEY = "rift-legacy-stats";

const LEGACY_SEASON_STATS_KEY = "rift-player-season-stats";
const LEGACY_KDA_KEY = "rift-player-kda-stats";
const LEGACY_MVP_KEY = "rift-player-mvp-stats";
const PLAYER_HISTORY_KEY = "rift-player-history";

export type Competition = { type: "league" | "international"; id: string };
export type GameStage = "regular" | "playoff";

export type GameLogRow = {
  playerId: string;
  teamSlug: string;
  role: Role;
  championId: string;
  opponentTeamSlug: string;
  side: "blue" | "red";
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  result: "win" | "loss";
  isGameMvp: boolean;
  competition: Competition;
  stage: GameStage;
  seriesId: string;
  gameNumber: number;
  year: number;
  split: SplitName;
};

/** Agregatul unei linii (jucător × campion): [jocuri, victorii, kills, deaths, assists, suma notelor, Game MVP]. */
export type StatTuple = [number, number, number, number, number, number, number];

export type ArchivedPlayer = {
  teamSlug: string;
  role: Role;
  /** Pe stage, apoi pe campion. */
  stages: Partial<Record<GameStage, Record<string, StatTuple>>>;
};

export type ArchivedCompetition = {
  competition: Competition;
  players: Record<string, ArchivedPlayer>;
};

export type ArchivedSplit = {
  year: number;
  split: SplitName;
  /** Cheia: `competitionKey` („league:lck”). */
  competitions: Record<string, ArchivedCompetition>;
};

/** Cheia: „2027-winter”. */
export type SplitArchive = Record<string, ArchivedSplit>;

/** Statisticile de dinainte de §9: fără campion pe K/D/A, fără stage. */
export type LegacyPlayerStats = {
  games: number;
  wins: number;
  scoreSum: number;
  /** K/D/A din vechiul store de KDA (are numărul lui de jocuri). */
  kda: { games: number; kills: number; deaths: number; assists: number } | null;
  gameMvps: number;
  /** Din `rift-player-history`, la momentul migrării: jocuri, victorii, suma notelor pe campion. */
  champions: Record<string, { games: number; wins: number; scoreSum: number }>;
};

export type LegacyStats = { players: Record<string, LegacyPlayerStats> };

export const competitionKey = (competition: Competition) => `${competition.type}:${competition.id}`;

// Numele afișate ale competițiilor (și ale ligilor vechi din premiile reale, §10.3). Restul: id-ul cu majuscule.
const COMPETITION_LABELS: Record<string, string> = {
  "eu-lcs": "EU LCS",
  "na-lcs": "NA LCS",
  lms: "LMS",
  worlds: "Worlds",
  msi: "MSI",
  "first-stand": "First Stand",
};

export const competitionLabel = (competition: Competition) =>
  COMPETITION_LABELS[competition.id] ?? competition.id.replace(/-/g, " ").toUpperCase();
export const splitKey = (year: number, split: SplitName) => `${year}-${split}`;

const emptyTuple = (): StatTuple => [0, 0, 0, 0, 0, 0, 0];

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  return window.localStorage ?? null;
}

function readJson<T>(key: string, fallback: T): T {
  const store = storage();
  if (!store) return fallback;
  try {
    const raw = readStorageItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

// ─── Migrarea: store-urile vechi → „Legacy” ──────────────────────────────────
const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/**
 * O singură dată: ce există în store-urile vechi devine „Legacy”, apoi store-urile vechi se șterg.
 * Jocurile, victoriile și nota medie vin din store-ul de sezon și din istoricul jucătorului (care acoperă tot de la
 * New Game, deci și split-urile anterioare); K/D/A din store-ul de KDA.
 */
export function migrateLegacyStats() {
  const store = storage();
  if (!store) return;
  const seasonRaw = readStorageItem(LEGACY_SEASON_STATS_KEY);
  const kdaRaw = readStorageItem(LEGACY_KDA_KEY);
  if (seasonRaw === null && kdaRaw === null) return;
  if (readStorageItem(LEGACY_STATS_KEY) !== null) {
    safeRemoveItem(LEGACY_SEASON_STATS_KEY);
    safeRemoveItem(LEGACY_KDA_KEY);
    return;
  }

  const players: Record<string, LegacyPlayerStats> = {};
  const ensure = (playerId: string) =>
    (players[playerId] ??= { games: 0, wins: 0, scoreSum: 0, kda: null, gameMvps: 0, champions: {} });

  // Istoricul pe campion (tot de la New Game): jocuri, victorii, note.
  // Formatul compact sau cel vechi.
  const history = normalizePlayerHistoryStore(readJson<unknown>(PLAYER_HISTORY_KEY, {}));
  for (const [playerId, record] of Object.entries(history ?? {})) {
    for (const [championId, line] of Object.entries(record?.champions ?? {}) as [string, PlayerHistoryStatLine][]) {
      const games = finite(line?.games);
      if (games <= 0) continue;
      const entry = ensure(playerId);
      entry.champions[championId] = { games, wins: finite(line.wins), scoreSum: finite(line.scoreSum) };
      entry.games += games;
      entry.wins += finite(line.wins);
      entry.scoreSum += finite(line.scoreSum);
    }
  }

  // Store-ul de sezon (doar split-ul curent): pentru jucătorii fără istoric.
  try {
    const season = seasonRaw ? (JSON.parse(seasonRaw) as { logs?: Array<{ playerId?: unknown; score?: unknown; result?: unknown }> }) : null;
    const bySeason = new Map<string, { games: number; wins: number; scoreSum: number }>();
    for (const log of season?.logs ?? []) {
      if (typeof log?.playerId !== "string") continue;
      const line = bySeason.get(log.playerId) ?? { games: 0, wins: 0, scoreSum: 0 };
      line.games += 1;
      if (log.result === "win") line.wins += 1;
      line.scoreSum += finite(log.score);
      bySeason.set(log.playerId, line);
    }
    for (const [playerId, line] of bySeason) {
      const entry = ensure(playerId);
      if (entry.games >= line.games) continue;
      entry.games = line.games;
      entry.wins = line.wins;
      entry.scoreSum = line.scoreSum;
    }
  } catch {
    // ignorat: store stricat
  }

  try {
    const kda = kdaRaw ? (JSON.parse(kdaRaw) as Record<string, { games?: unknown; totalKills?: unknown; totalDeaths?: unknown; totalAssists?: unknown }>) : {};
    for (const [playerId, record] of Object.entries(kda ?? {})) {
      const games = finite(record?.games);
      if (games <= 0) continue;
      ensure(playerId).kda = { games, kills: finite(record.totalKills), deaths: finite(record.totalDeaths), assists: finite(record.totalAssists) };
    }
  } catch {
    // ignorat: store stricat
  }

  // Game MVP-urile vechi (Series MVP rămâne în store-ul de MVP).
  const mvp = readJson<Record<string, unknown>>(LEGACY_MVP_KEY, {});
  const remainingMvp: Record<string, { gameMvps: number; seriesMvps: number }> = {};
  for (const [playerId, value] of Object.entries(mvp ?? {})) {
    const gameMvps = typeof value === "number" ? value : finite((value as { gameMvps?: unknown })?.gameMvps);
    const seriesMvps = typeof value === "number" ? 0 : finite((value as { seriesMvps?: unknown })?.seriesMvps);
    if (gameMvps > 0) ensure(playerId).gameMvps = gameMvps;
    remainingMvp[playerId] = { gameMvps: 0, seriesMvps };
  }

  if (Object.keys(players).length > 0 && !safeSetItem(LEGACY_STATS_KEY, JSON.stringify({ players } satisfies LegacyStats))) return;
  safeSetItem(LEGACY_MVP_KEY, JSON.stringify(remainingMvp));
  safeRemoveItem(LEGACY_SEASON_STATS_KEY);
  safeRemoveItem(LEGACY_KDA_KEY);
}

export function readLegacyStats(): LegacyStats | null {
  migrateLegacyStats();
  const legacy = readJson<LegacyStats | null>(LEGACY_STATS_KEY, null);
  return legacy && typeof legacy === "object" && legacy.players ? legacy : null;
}

// ─── Jurnalul ────────────────────────────────────────────────────────────────
let batchDepth = 0;
let pendingRows: GameLogRow[] = [];

function isGameLogRow(row: unknown): row is GameLogRow {
  const value = row as Partial<GameLogRow> | null;
  return (
    !!value &&
    typeof value.playerId === "string" &&
    typeof value.championId === "string" &&
    typeof value.score === "number" &&
    (value.stage === "regular" || value.stage === "playoff") &&
    !!value.competition &&
    typeof value.competition.id === "string" &&
    typeof value.year === "number"
  );
}

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const SPLITS: SplitName[] = ["winter", "spring", "summer"];

/** Dicționarele jurnalului compact: p = jucători, t = echipe, c = campioni, s = serii, k = competiții („league:lck”). */
type CompactDict = { p: string[]; t: string[]; c: string[]; s: string[]; k: string[] };
type CompactLog = { v: 2; d: CompactDict; r: number[][] };

// Rândul compact: [jucător, echipă, rol, campion, adversar, side (0 blue / 1 red), K, D, A, nota × 100, victorie,
// Game MVP, competiție, stage (0 regular / 1 playoff), serie, jocul, anul, split].
function encodeRow(row: GameLogRow, dict: CompactDict, index: Record<keyof CompactDict, Map<string, number>>): number[] {
  const idx = (key: keyof CompactDict, value: string) => {
    const known = index[key].get(value);
    if (known !== undefined) return known;
    dict[key].push(value);
    index[key].set(value, dict[key].length - 1);
    return dict[key].length - 1;
  };
  return [
    idx("p", row.playerId),
    idx("t", row.teamSlug),
    Math.max(0, ROLES.indexOf(row.role)),
    idx("c", row.championId),
    idx("t", row.opponentTeamSlug),
    row.side === "red" ? 1 : 0,
    row.kills,
    row.deaths,
    row.assists,
    Math.round(row.score * 100),
    row.result === "win" ? 1 : 0,
    row.isGameMvp ? 1 : 0,
    idx("k", competitionKey(row.competition)),
    row.stage === "playoff" ? 1 : 0,
    idx("s", row.seriesId),
    row.gameNumber,
    row.year,
    Math.max(0, SPLITS.indexOf(row.split)),
  ];
}

function parseCompetitionKey(key: string): Competition {
  const [type, ...rest] = key.split(":");
  return { type: type === "international" ? "international" : "league", id: rest.join(":") };
}

function decodeRow(r: number[], d: CompactDict): GameLogRow | null {
  if (!Array.isArray(r) || r.length < 18) return null;
  const playerId = d.p[r[0]];
  const championId = d.c[r[3]];
  const competition = d.k[r[12]];
  if (!playerId || !championId || !competition) return null;
  return {
    playerId,
    teamSlug: d.t[r[1]] ?? "",
    role: ROLES[r[2]] ?? "top",
    championId,
    opponentTeamSlug: d.t[r[4]] ?? "",
    side: r[5] === 1 ? "red" : "blue",
    kills: r[6],
    deaths: r[7],
    assists: r[8],
    score: r[9] / 100,
    result: r[10] === 1 ? "win" : "loss",
    isGameMvp: r[11] === 1,
    competition: parseCompetitionKey(competition),
    stage: r[13] === 1 ? "playoff" : "regular",
    seriesId: d.s[r[14]] ?? "",
    gameNumber: r[15],
    year: r[16],
    split: SPLITS[r[17]] ?? "winter",
  };
}

function encodeLog(rows: GameLogRow[]): CompactLog {
  const d: CompactDict = { p: [], t: [], c: [], s: [], k: [] };
  const index = { p: new Map<string, number>(), t: new Map<string, number>(), c: new Map<string, number>(), s: new Map<string, number>(), k: new Map<string, number>() };
  return { v: 2, d, r: rows.map((row) => encodeRow(row, d, index)) };
}

export function readGameLog(): GameLogRow[] {
  migrateLegacyStats();
  const raw = readJson<unknown>(GAME_LOG_KEY, null);
  // Formatul vechi (9204ec7): array de obiecte.
  if (Array.isArray(raw)) return raw.filter(isGameLogRow);
  const log = raw as Partial<CompactLog> | null;
  if (!log || log.v !== 2 || !log.d || !Array.isArray(log.r)) return [];
  return log.r.map((row) => decodeRow(row, log.d!)).filter((row): row is GameLogRow => row !== null);
}

function appendRows(rows: GameLogRow[]) {
  if (!storage() || rows.length === 0) return;
  const log = readGameLog();
  log.push(...rows);
  safeSetItem(GAME_LOG_KEY, JSON.stringify(encodeLog(log)));
}

/** Simularea unei serii AI vs AI scrie o singură dată, la final (ca istoricul). */
export function beginGameLogBatch() {
  batchDepth += 1;
}

export function flushGameLogBatch() {
  if (batchDepth === 0) return;
  batchDepth -= 1;
  if (batchDepth > 0 || pendingRows.length === 0) return;
  const rows = pendingRows;
  pendingRows = [];
  appendRows(rows);
}

export function recordGameLogRows(rows: GameLogRow[]) {
  if (!storage() || rows.length === 0) return;
  // Migrarea înainte ca istoricul jucătorului să primească jocul ăsta (Legacy = doar jocurile de dinainte).
  migrateLegacyStats();
  const rounded = rows.map((row) => ({ ...row, score: Math.round(row.score * 100) / 100 }));
  if (batchDepth > 0) {
    pendingRows.push(...rounded);
    return;
  }
  appendRows(rounded);
}

// ─── Arhiva ──────────────────────────────────────────────────────────────────
export function readSplitArchive(): SplitArchive {
  const archive = readJson<SplitArchive>(SPLIT_ARCHIVE_KEY, {});
  return archive && typeof archive === "object" && !Array.isArray(archive) ? archive : {};
}

function addRowToTuple(tuple: StatTuple, row: Pick<GameLogRow, "result" | "kills" | "deaths" | "assists" | "score" | "isGameMvp">) {
  tuple[0] += 1;
  if (row.result === "win") tuple[1] += 1;
  tuple[2] += row.kills;
  tuple[3] += row.deaths;
  tuple[4] += row.assists;
  tuple[5] += row.score;
  if (row.isGameMvp) tuple[6] += 1;
}

/**
 * La sfârșitul split-ului: rândurile din jurnal se adaugă în arhivă (fiecare la split-ul lui), apoi jurnalul se
 * golește. Sincron, deci nu se poate arhiva de două ori același rând.
 */
export function archiveGameLog() {
  const store = storage();
  if (!store) return;
  flushGameLogBatch();
  const rows = readGameLog();
  if (rows.length === 0) return;

  const archive = readSplitArchive();
  for (const row of rows) {
    const split = (archive[splitKey(row.year, row.split)] ??= { year: row.year, split: row.split, competitions: {} });
    const competition = (split.competitions[competitionKey(row.competition)] ??= { competition: row.competition, players: {} });
    const player = (competition.players[row.playerId] ??= { teamSlug: row.teamSlug, role: row.role, stages: {} });
    // Echipa și rolul: ultimele din split.
    player.teamSlug = row.teamSlug;
    player.role = row.role;
    const stage = (player.stages[row.stage] ??= {});
    const tuple = (stage[row.championId] ??= emptyTuple());
    addRowToTuple(tuple, row);
  }
  for (const split of Object.values(archive)) {
    for (const competition of Object.values(split.competitions)) {
      for (const player of Object.values(competition.players)) {
        for (const stage of Object.values(player.stages)) {
          for (const tuple of Object.values(stage ?? {})) tuple[5] = Math.round(tuple[5] * 100) / 100;
        }
      }
    }
  }

  // Jurnalul se golește doar dacă arhiva s-a scris (altfel userul vede „Save storage is full” și nu pierde jocurile).
  if (!safeSetItem(SPLIT_ARCHIVE_KEY, JSON.stringify(archive))) return;
  safeRemoveItem(GAME_LOG_KEY);
}

// ─── Agregarea pentru afișare ────────────────────────────────────────────────
export type ChampionStatLine = {
  championId: string;
  games: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  assists: number;
  scoreSum: number;
  gameMvps: number;
  /** false pe liniile Legacy (fără K/D/A pe campion). */
  hasKda: boolean;
};

export type PlayerStatSummary = {
  games: number;
  wins: number;
  losses: number;
  /** null când nu există K/D/A (Legacy fără store de KDA). */
  kda: { games: number; kills: number; deaths: number; assists: number } | null;
  scoreSum: number;
  gameMvps: number;
  champions: ChampionStatLine[];
};

/** Selecția din UI: split-ul („2027-winter”, „career”, „legacy”), competiția (sau „all”) și stage-ul (sau „all”). */
export type StatSelection = { split: string; competition: string; stage: GameStage | "all" };

export const CURRENT_SPLIT_SELECTION = "current";
export const CAREER_SELECTION = "career";
export const LEGACY_SELECTION = "legacy";

export type StatSources = { log: GameLogRow[]; archive: SplitArchive; legacy: LegacyStats | null; currentSplitKey: string };

export function readStatSources(currentYear: number, currentSplit: SplitName): StatSources {
  return { log: readGameLog(), archive: readSplitArchive(), legacy: readLegacyStats(), currentSplitKey: splitKey(currentYear, currentSplit) };
}

/** Liniile (jucător × campion) din jurnal și din arhivă, pentru selecție. */
function collectLines(sources: StatSources, playerId: string | null, selection: StatSelection) {
  const lines = new Map<string, Map<string, StatTuple>>(); // playerId → championId → tuple
  const add = (pid: string, championId: string) => {
    const byChampion = lines.get(pid) ?? new Map<string, StatTuple>();
    lines.set(pid, byChampion);
    const tuple = byChampion.get(championId) ?? emptyTuple();
    byChampion.set(championId, tuple);
    return tuple;
  };
  const splitMatches = (key: string) =>
    selection.split === CAREER_SELECTION || key === (selection.split === CURRENT_SPLIT_SELECTION ? sources.currentSplitKey : selection.split);
  const competitionMatches = (key: string) => selection.competition === "all" || selection.competition === key;
  const stageMatches = (stage: GameStage) => selection.stage === "all" || selection.stage === stage;

  for (const row of sources.log) {
    if (playerId && row.playerId !== playerId) continue;
    if (!splitMatches(splitKey(row.year, row.split)) || !competitionMatches(competitionKey(row.competition)) || !stageMatches(row.stage)) continue;
    addRowToTuple(add(row.playerId, row.championId), row);
  }
  for (const [key, split] of Object.entries(sources.archive)) {
    if (!splitMatches(key)) continue;
    for (const [compKey, competition] of Object.entries(split.competitions)) {
      if (!competitionMatches(compKey)) continue;
      for (const [pid, player] of Object.entries(competition.players)) {
        if (playerId && pid !== playerId) continue;
        for (const [stage, champions] of Object.entries(player.stages) as [GameStage, Record<string, StatTuple>][]) {
          if (!stageMatches(stage)) continue;
          for (const [championId, source] of Object.entries(champions ?? {})) {
            const tuple = add(pid, championId);
            source.forEach((value, index) => (tuple[index] += value));
          }
        }
      }
    }
  }
  return lines;
}

function summarize(byChampion: Map<string, StatTuple> | undefined): PlayerStatSummary {
  const champions: ChampionStatLine[] = [...(byChampion ?? new Map<string, StatTuple>()).entries()].map(([championId, t]) => ({
    championId,
    games: t[0],
    wins: t[1],
    losses: t[0] - t[1],
    kills: t[2],
    deaths: t[3],
    assists: t[4],
    scoreSum: t[5],
    gameMvps: t[6],
    hasKda: true,
  }));
  const total = champions.reduce(
    (sum, line) => {
      sum.games += line.games;
      sum.wins += line.wins;
      sum.kills += line.kills;
      sum.deaths += line.deaths;
      sum.assists += line.assists;
      sum.scoreSum += line.scoreSum;
      sum.gameMvps += line.gameMvps;
      return sum;
    },
    { games: 0, wins: 0, kills: 0, deaths: 0, assists: 0, scoreSum: 0, gameMvps: 0 },
  );
  return {
    games: total.games,
    wins: total.wins,
    losses: total.games - total.wins,
    kda: total.games > 0 ? { games: total.games, kills: total.kills, deaths: total.deaths, assists: total.assists } : null,
    scoreSum: total.scoreSum,
    gameMvps: total.gameMvps,
    champions,
  };
}

function summarizeLegacy(entry: LegacyPlayerStats | undefined): PlayerStatSummary {
  if (!entry) return { games: 0, wins: 0, losses: 0, kda: null, scoreSum: 0, gameMvps: 0, champions: [] };
  return {
    games: entry.games,
    wins: entry.wins,
    losses: entry.games - entry.wins,
    kda: entry.kda,
    scoreSum: entry.scoreSum,
    gameMvps: entry.gameMvps,
    champions: Object.entries(entry.champions).map(([championId, line]) => ({
      championId,
      games: line.games,
      wins: line.wins,
      losses: line.games - line.wins,
      kills: 0,
      deaths: 0,
      assists: 0,
      scoreSum: line.scoreSum,
      gameMvps: 0,
      hasKda: false,
    })),
  };
}

/** Statisticile unui jucător pe selecție. */
export function getPlayerStatSummary(sources: StatSources, playerId: string, selection: StatSelection): PlayerStatSummary {
  if (selection.split === LEGACY_SELECTION) return summarizeLegacy(sources.legacy?.players[playerId]);
  return summarize(collectLines(sources, playerId, selection).get(playerId));
}

/** Statisticile tuturor jucătorilor pe selecție (premiile de sezon, Finals MVP). */
export function getAllPlayerStatSummaries(sources: StatSources, selection: StatSelection): Map<string, PlayerStatSummary> {
  const lines = collectLines(sources, null, selection);
  return new Map([...lines.entries()].map(([pid, byChampion]) => [pid, summarize(byChampion)]));
}

/** Split-urile cu date (curent + arhivate), cel mai recent primul. */
export function listStatSplits(sources: StatSources): { key: string; year: number; split: SplitName }[] {
  const seen = new Map<string, { key: string; year: number; split: SplitName }>();
  for (const [key, split] of Object.entries(sources.archive)) seen.set(key, { key, year: split.year, split: split.split });
  for (const row of sources.log) {
    const key = splitKey(row.year, row.split);
    if (!seen.has(key)) seen.set(key, { key, year: row.year, split: row.split });
  }
  const order: SplitName[] = ["winter", "spring", "summer"];
  return [...seen.values()].sort((a, b) => b.year - a.year || order.indexOf(b.split) - order.indexOf(a.split));
}

/** Competițiile cu date în selecția de split (fără „all”). */
export function listStatCompetitions(sources: StatSources, splitSelection: string): Competition[] {
  if (splitSelection === LEGACY_SELECTION) return [];
  const resolved = splitSelection === CURRENT_SPLIT_SELECTION ? sources.currentSplitKey : splitSelection;
  const matches = (key: string) => splitSelection === CAREER_SELECTION || key === resolved;
  const found = new Map<string, Competition>();
  for (const row of sources.log) if (matches(splitKey(row.year, row.split))) found.set(competitionKey(row.competition), row.competition);
  for (const [key, split] of Object.entries(sources.archive)) {
    if (!matches(key)) continue;
    for (const competition of Object.values(split.competitions)) found.set(competitionKey(competition.competition), competition.competition);
  }
  // Ligile înaintea turneelor internaționale.
  return [...found.values()].sort((a, b) => (a.type === b.type ? a.id.localeCompare(b.id) : a.type === "league" ? -1 : 1));
}

export function resetGameLog() {
  batchDepth = 0;
  pendingRows = [];
  safeRemoveItem(GAME_LOG_KEY);
}
