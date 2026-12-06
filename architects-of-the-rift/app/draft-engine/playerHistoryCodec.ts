// Istoricul jucătorului (`rift-player-history`): normalizarea și formatul compact.
//
// Formatul compact (v2), fără pierderi: campionii sunt indecși într-un dicționar (`c`), iar fiecare linie e un array
// în ordinea câmpurilor din obiect. Notele (scoreSum, recentScores) rămân cu precizie completă, deci simularea
// citește exact aceleași valori. Ordinea jucătorilor și a liniilor se păstrează.
//
//   { v: 2, c: [campioni], p: { [playerId]: [liniiCampion, liniiMatchup] } }
//   linie campion: [campion, games, wins, scoreSum, lastUpdatedAt, recentScores, recentResults]
//   linie matchup: [campion, campionAdvers, games, wins, scoreSum, lastUpdatedAt, recentScores, recentResults]
//   recentResults: șir de cifre („101101”) când toate valorile sunt 0 / 1, altfel array.
//
// Formatul vechi (obiecte, cheia de matchup „campion__vs__advers”) se citește în continuare.
// Fără importuri din alte module ale motorului (îl folosesc storageMigration, playerHistoryStorage, gameLogStorage).

import type { PlayerHistoryRecord, PlayerHistoryStatLine, PlayerHistoryStore } from "./playerHistoryTypes";

const MATCHUP_SEPARATOR = "__vs__";

export function emptyHistoryStatLine(): PlayerHistoryStatLine {
  return { games: 0, wins: 0, scoreSum: 0, recentScores: [], recentResults: [], lastUpdatedAt: 0 };
}

const finiteOr0 = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const finiteList = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is number => typeof v === "number" && Number.isFinite(v)) : []);

export function normalizeHistoryStatLine(line?: Partial<PlayerHistoryStatLine> | null): PlayerHistoryStatLine {
  return {
    games: finiteOr0(line?.games),
    wins: finiteOr0(line?.wins),
    scoreSum: finiteOr0(line?.scoreSum),
    recentScores: finiteList(line?.recentScores),
    recentResults: finiteList(line?.recentResults),
    lastUpdatedAt: finiteOr0(line?.lastUpdatedAt),
  };
}

function normalizeRecord(record?: Partial<PlayerHistoryRecord> | null): PlayerHistoryRecord {
  const champions: Record<string, PlayerHistoryStatLine> = {};
  const matchups: Record<string, PlayerHistoryStatLine> = {};
  const rawChampions = record?.champions ?? {};
  if (rawChampions && typeof rawChampions === "object") {
    for (const [key, value] of Object.entries(rawChampions)) champions[key] = normalizeHistoryStatLine(value as Partial<PlayerHistoryStatLine>);
  }
  const rawMatchups = record?.matchups ?? {};
  if (rawMatchups && typeof rawMatchups === "object") {
    for (const [key, value] of Object.entries(rawMatchups)) matchups[key] = normalizeHistoryStatLine(value as Partial<PlayerHistoryStatLine>);
  }
  return { champions, matchups };
}

// ─── Formatul compact ────────────────────────────────────────────────────────
type CompactResults = string | number[];
type CompactChampionLine = [number, number, number, number, number, number[], CompactResults];
type CompactMatchupLine = [number, number, number, number, number, number, number[], CompactResults];
type CompactHistory = { v: 2; c: string[]; p: Record<string, [CompactChampionLine[], CompactMatchupLine[]]> };

const isCompact = (raw: unknown): raw is CompactHistory =>
  !!raw && typeof raw === "object" && (raw as { v?: unknown }).v === 2 && Array.isArray((raw as { c?: unknown }).c) && typeof (raw as { p?: unknown }).p === "object";

const encodeResults = (values: number[]): CompactResults => (values.every((v) => v === 0 || v === 1) ? values.join("") : values);
const decodeResults = (value: unknown): number[] => (typeof value === "string" ? [...value].map((digit) => (digit === "1" ? 1 : 0)) : finiteList(value));

export function encodePlayerHistoryStore(store: PlayerHistoryStore): CompactHistory {
  const c: string[] = [];
  const index = new Map<string, number>();
  const idx = (id: string) => {
    let i = index.get(id);
    if (i === undefined) {
      i = c.length;
      c.push(id);
      index.set(id, i);
    }
    return i;
  };
  const p: CompactHistory["p"] = {};
  for (const [playerId, record] of Object.entries(store)) {
    const championLines: CompactChampionLine[] = Object.entries(record.champions ?? {}).map(([championId, line]) => [
      idx(championId),
      line.games,
      line.wins,
      line.scoreSum,
      line.lastUpdatedAt,
      line.recentScores,
      encodeResults(line.recentResults),
    ]);
    const matchupLines: CompactMatchupLine[] = [];
    for (const [key, line] of Object.entries(record.matchups ?? {})) {
      const split = key.indexOf(MATCHUP_SEPARATOR);
      if (split < 0) continue;
      matchupLines.push([
        idx(key.slice(0, split)),
        idx(key.slice(split + MATCHUP_SEPARATOR.length)),
        line.games,
        line.wins,
        line.scoreSum,
        line.lastUpdatedAt,
        line.recentScores,
        encodeResults(line.recentResults),
      ]);
    }
    p[playerId] = [championLines, matchupLines];
  }
  return { v: 2, c, p };
}

function decodePlayerHistoryStore(raw: CompactHistory): PlayerHistoryStore {
  const store: PlayerHistoryStore = {};
  const champion = (i: unknown) => (typeof i === "number" ? raw.c[i] : undefined);
  for (const [playerId, value] of Object.entries(raw.p)) {
    const [championLines, matchupLines] = Array.isArray(value) ? value : [[], []];
    const record: PlayerHistoryRecord = { champions: {}, matchups: {} };
    for (const line of Array.isArray(championLines) ? championLines : []) {
      const id = champion(line?.[0]);
      if (!id) continue;
      record.champions[id] = normalizeHistoryStatLine({
        games: line[1],
        wins: line[2],
        scoreSum: line[3],
        lastUpdatedAt: line[4],
        recentScores: line[5],
        recentResults: decodeResults(line[6]),
      });
    }
    for (const line of Array.isArray(matchupLines) ? matchupLines : []) {
      const own = champion(line?.[0]);
      const enemy = champion(line?.[1]);
      if (!own || !enemy) continue;
      record.matchups[`${own}${MATCHUP_SEPARATOR}${enemy}`] = normalizeHistoryStatLine({
        games: line[2],
        wins: line[3],
        scoreSum: line[4],
        lastUpdatedAt: line[5],
        recentScores: line[6],
        recentResults: decodeResults(line[7]),
      });
    }
    store[playerId] = record;
  }
  return store;
}

/** Istoricul citit din localStorage, în oricare format (compact sau vechi), normalizat. */
export function normalizePlayerHistoryStore(raw: unknown): PlayerHistoryStore {
  if (!raw || typeof raw !== "object") return {};
  if (isCompact(raw)) return decodePlayerHistoryStore(raw);
  const normalized: PlayerHistoryStore = {};
  for (const [playerId, value] of Object.entries(raw as Record<string, unknown>)) {
    normalized[playerId] = normalizeRecord(value as Partial<PlayerHistoryRecord>);
  }
  return normalized;
}

/** Textul de scris în localStorage (formatul compact). */
export function serializePlayerHistoryStore(store: PlayerHistoryStore): string {
  return JSON.stringify(encodePlayerHistoryStore(store));
}
