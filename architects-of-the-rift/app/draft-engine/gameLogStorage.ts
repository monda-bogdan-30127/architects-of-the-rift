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
import { competitionKey, decodeCompactLog, encodeLog, type Competition, type GameLogRow, type GameStage } from "./gameLogCodec";

export { competitionKey, type Competition, type GameLogRow, type GameStage };

const GAME_LOG_KEY = "rift-game-log";
export const SPLIT_ARCHIVE_KEY = "rift-split-archive";
const LEGACY_STATS_KEY = "rift-legacy-stats";

const LEGACY_SEASON_STATS_KEY = "rift-player-season-stats";
const LEGACY_KDA_KEY = "rift-player-kda-stats";
const LEGACY_MVP_KEY = "rift-player-mvp-stats";
const PLAYER_HISTORY_KEY = "rift-player-history";

/** Agregatul unei linii (jucător × campion): [jocuri, victorii, kills, deaths, assists, suma notelor, Game MVP]. */
export type StatTuple = [number, number, number, number, number, number, number];

type ArchivedPlayer = {
  teamSlug: string;
  role: Role;
  /** Pe stage, apoi pe campion. */
  stages: Partial<Record<GameStage, Record<string, StatTuple>>>;
};

type ArchivedCompetition = {
  competition: Competition;
  players: Record<string, ArchivedPlayer>;
};

export type ArchivedSplit = {
  year: number;
  /** null = anul întreg, comasat (STORAGE_COMPACTION §2; cheia „2027-year”), sau intrarea „Before 20XX”. */
  split: SplitName | null;
  /** Doar la intrarea „Before 20XX” (cheia „before”): anul 20XX. Tuplurile sunt totaluri (campionul `TOTALS_CHAMPION`). */
  before?: number;
  /** Cheia: `competitionKey` („league:lck”). */
  competitions: Record<string, ArchivedCompetition>;
};

/** Cheia: „2027-winter”, sau „2027-year” pentru un an comasat. */
export type SplitArchive = Record<string, ArchivedSplit>;

/** Statisticile de dinainte de §9: fără campion pe K/D/A, fără stage. */
type LegacyPlayerStats = {
  games: number;
  wins: number;
  scoreSum: number;
  /** K/D/A din vechiul store de KDA (are numărul lui de jocuri). */
  kda: { games: number; kills: number; deaths: number; assists: number } | null;
  gameMvps: number;
  /** Din `rift-player-history`, la momentul migrării: jocuri, victorii, suma notelor pe campion. */
  champions: Record<string, { games: number; wins: number; scoreSum: number }>;
};

type LegacyStats = { players: Record<string, LegacyPlayerStats> };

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

function readLegacyStats(): LegacyStats | null {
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

export function readGameLog(): GameLogRow[] {
  migrateLegacyStats();
  const raw = readJson<unknown>(GAME_LOG_KEY, null);
  // Formatul vechi (9204ec7): array de obiecte.
  if (Array.isArray(raw)) return raw.filter(isGameLogRow);
  return decodeCompactLog(raw) ?? [];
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

// ─── Comasarea pe ani (STORAGE_COMPACTION §2) și „Before 20XX” (decizia după raportul pe 6 ani) ──────────────
const yearArchiveKey = (year: number) => `${year}-year`;
/** Intrarea unică „Before 20XX”: anii mai vechi de 5 ani, doar totaluri (fără campioni). */
export const BEFORE_ARCHIVE_KEY = "before";
/** Campionul „pseudo” al intrării „Before 20XX”: totalurile jucătorului pe competiție și stage. */
const TOTALS_CHAMPION = "*";
/** Câți ani rămân cu împărțirea pe campioni: în anul N, anii < N − 5 intră în „Before N−5”. */
const KEEP_CHAMPION_YEARS = 5;

const SPLIT_ORDER: (SplitName | null)[] = [null, "winter", "spring", "summer"];

function roundScores(split: ArchivedSplit) {
  for (const competition of Object.values(split.competitions)) {
    for (const player of Object.values(competition.players)) {
      for (const stage of Object.values(player.stages)) {
        for (const tuple of Object.values(stage ?? {})) tuple[5] = Math.round(tuple[5] * 100) / 100;
      }
    }
  }
}

/** Adună `sources` (în ordine cronologică) în `merged`; `totalsOnly` = toți campionii unui stage într-un singur tuplu. */
function mergeInto(merged: ArchivedSplit, sources: ArchivedSplit[], totalsOnly: boolean) {
  for (const split of sources) {
    for (const [compKey, competition] of Object.entries(split.competitions)) {
      const target = (merged.competitions[compKey] ??= { competition: competition.competition, players: {} });
      for (const [playerId, player] of Object.entries(competition.players)) {
        const into = (target.players[playerId] ??= { teamSlug: player.teamSlug, role: player.role, stages: {} });
        // Echipa și rolul: din ultima sursă (ultimul split).
        into.teamSlug = player.teamSlug;
        into.role = player.role;
        for (const [stage, champions] of Object.entries(player.stages) as [GameStage, Record<string, StatTuple>][]) {
          const stageInto = (into.stages[stage] ??= {});
          for (const [championId, tuple] of Object.entries(champions ?? {})) {
            const sum = (stageInto[totalsOnly ? TOTALS_CHAMPION : championId] ??= emptyTuple());
            tuple.forEach((value, index) => {
              sum[index] += value;
            });
          }
        }
      }
    }
  }
  roundScores(merged);
}

/**
 * Pasul 1: split-urile din anii mai vechi decât anul trecut (`< newYear - 1`) devin „2027-year” (`split: null`), tuplurile
 * adunate pe competiție → jucător → stage → campion. Un an pe apel (fiecare an e propriul commit). false = nimic de făcut.
 */
function compactOneYear(newYear: number): boolean {
  const archive = readSplitArchive();
  const years = Object.entries(archive)
    .filter(([key, split]) => key !== BEFORE_ARCHIVE_KEY && split.split !== null && split.year < newYear - 1 && split.year >= newYear - KEEP_CHAMPION_YEARS)
    .map(([, split]) => split.year);
  if (years.length === 0) return false;
  const year = Math.min(...years);
  const yearKey = yearArchiveKey(year);
  const entries = Object.entries(archive).filter(([key, split]) => key !== BEFORE_ARCHIVE_KEY && split.year === year && split.split !== null);
  const merged: ArchivedSplit = { year, split: null, competitions: {} };
  // Un an comasat deja (n-ar trebui să existe lângă split-uri) intră primul, apoi split-urile în ordine.
  const sources = [...(archive[yearKey] ? [archive[yearKey]] : []), ...entries.map(([, split]) => split)];
  sources.sort((a, b) => SPLIT_ORDER.indexOf(a.split) - SPLIT_ORDER.indexOf(b.split));
  mergeInto(merged, sources, false);
  for (const [key] of entries) delete archive[key];
  archive[yearKey] = merged;
  safeSetItem(SPLIT_ARCHIVE_KEY, JSON.stringify(archive));
  return true;
}

/**
 * Pasul 2: tot ce e mai vechi de 5 ani (`< newYear - 5`; ani comasați sau, dacă au rămas, split-uri) intră în intrarea
 * unică „Before 20XX” (`before: newYear - 5`), doar cu totalurile pe jucător, competiție și stage. false = nimic de făcut.
 */
function compactIntoBefore(newYear: number): boolean {
  const cutoff = newYear - KEEP_CHAMPION_YEARS;
  const archive = readSplitArchive();
  const old = Object.entries(archive).filter(([key, split]) => key !== BEFORE_ARCHIVE_KEY && split.year < cutoff);
  const current = archive[BEFORE_ARCHIVE_KEY];
  if (old.length === 0 && (!current || (current.before ?? current.year) >= cutoff)) return false;
  const merged: ArchivedSplit = { year: cutoff, split: null, before: cutoff, competitions: {} };
  const sources = old.map(([, split]) => split);
  sources.sort((a, b) => a.year - b.year || SPLIT_ORDER.indexOf(a.split) - SPLIT_ORDER.indexOf(b.split));
  mergeInto(merged, [...(current ? [current] : []), ...sources], true);
  for (const [key] of old) delete archive[key];
  archive[BEFORE_ARCHIVE_KEY] = merged;
  safeSetItem(SPLIT_ARCHIVE_KEY, JSON.stringify(archive));
  return true;
}

/**
 * La trecerea în anul `newYear` (după Worlds), separat de commit-ul de sfârșit de split: întâi anii mai vechi de 5 ani
 * intră în „Before 20XX”, apoi split-urile anului dinainte de cel trecut devin „20XX · Full year”. Fiecare pas e propriul
 * commit (`commit` = runAtomically la apelant), ca jurnalul fiecăruia să rămână mic. Idempotent; un pas nesalvat se reia
 * la următoarea încărcare. Simularea nu citește arhiva.
 */
export function compactSplitArchive(newYear: number, commit: (step: () => void) => boolean = (step) => (step(), true)) {
  let changed = true;
  for (let guard = 0; changed && guard < 50; guard += 1) {
    changed = false;
    if (!commit(() => (changed = compactIntoBefore(newYear) || changed))) return false;
    if (!commit(() => (changed = compactOneYear(newYear) || changed))) return false;
  }
  return true;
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
  const all: ChampionStatLine[] = [...(byChampion ?? new Map<string, StatTuple>()).entries()].map(([championId, t]) => ({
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
  // „Before 20XX” are doar totaluri (TOTALS_CHAMPION): intră în sumar, nu și în tabelul de campioni.
  const champions = all.filter((line) => line.championId !== TOTALS_CHAMPION);
  const total = all.reduce(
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
export type StatSplitEntry = { key: string; year: number; split: SplitName | null; before?: number };

export function listStatSplits(sources: StatSources): StatSplitEntry[] {
  const seen = new Map<string, StatSplitEntry>();
  for (const [key, split] of Object.entries(sources.archive)) {
    seen.set(key, split.before !== undefined ? { key, year: split.year, split: null, before: split.before } : { key, year: split.year, split: split.split });
  }
  for (const row of sources.log) {
    const key = splitKey(row.year, row.split);
    if (!seen.has(key)) seen.set(key, { key, year: row.year, split: row.split });
  }
  const order: SplitName[] = ["winter", "spring", "summer"];
  // Anul comasat (split null) nu are split-uri lângă el; în același an ar sta după ele.
  const rank = (split: SplitName | null) => (split === null ? -1 : order.indexOf(split));
  // „Before 20XX” e ultima (cea mai veche).
  return [...seen.values()].sort(
    (a, b) => Number(a.before !== undefined) - Number(b.before !== undefined) || b.year - a.year || rank(b.split) - rank(a.split),
  );
}

/** Competițiile cu date în selecția de split (fără „all”). */
/** Competițiile cu jocuri în selecție; cu `playerId`, doar cele în care jucătorul are jocuri (PLAYTEST_2 A4). */
export function listStatCompetitions(sources: StatSources, splitSelection: string, playerId?: string | null): Competition[] {
  if (splitSelection === LEGACY_SELECTION) return [];
  const resolved = splitSelection === CURRENT_SPLIT_SELECTION ? sources.currentSplitKey : splitSelection;
  const matches = (key: string) => splitSelection === CAREER_SELECTION || key === resolved;
  const found = new Map<string, Competition>();
  for (const row of sources.log) if (matches(splitKey(row.year, row.split)) && (!playerId || row.playerId === playerId)) found.set(competitionKey(row.competition), row.competition);
  for (const [key, split] of Object.entries(sources.archive)) {
    if (!matches(key)) continue;
    for (const competition of Object.values(split.competitions)) if (!playerId || competition.players[playerId]) found.set(competitionKey(competition.competition), competition.competition);
  }
  // Ligile înaintea turneelor internaționale.
  return [...found.values()].sort((a, b) => (a.type === b.type ? a.id.localeCompare(b.id) : a.type === "league" ? -1 : 1));
}

