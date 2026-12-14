// Formatul compact al jurnalului de joc (`rift-game-log`, v2), fără importuri din modulele de stocare: îl folosesc
// gameLogStorage și jurnalul de commit (app/utils/journalOps.ts, care aplică rândurile noi și la recuperare).
//
// Rândurile sunt array-uri de numere, iar textele (jucător, echipă, campion, serie, competiție) sunt indecși în
// dicționarele jurnalului. ~50 de octeți pe rând în loc de ~330.

import type { Role } from "@/app/types/champion";
import type { SplitName } from "@/app/utils/splitHistoryStorage";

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

export const competitionKey = (competition: Competition) => `${competition.type}:${competition.id}`;

/** Identitatea unui rând (un jucător joacă o dată într-un joc): jurnalul de commit nu adaugă același rând de două ori. */
export const gameLogRowId = (row: Pick<GameLogRow, "seriesId" | "gameNumber" | "playerId">) => `${row.seriesId}#${row.gameNumber}#${row.playerId}`;

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const SPLITS: SplitName[] = ["winter", "spring", "summer"];

/** Dicționarele jurnalului compact: p = jucători, t = echipe, c = campioni, s = serii, k = competiții („league:lck”). */
type CompactDict = { p: string[]; t: string[]; c: string[]; s: string[]; k: string[] };
export type CompactLog = { v: 2; d: CompactDict; r: number[][] };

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

export function encodeLog(rows: GameLogRow[]): CompactLog {
  const d: CompactDict = { p: [], t: [], c: [], s: [], k: [] };
  const index = { p: new Map<string, number>(), t: new Map<string, number>(), c: new Map<string, number>(), s: new Map<string, number>(), k: new Map<string, number>() };
  return { v: 2, d, r: rows.map((row) => encodeRow(row, d, index)) };
}

/** Rândurile unui jurnal compact; null = nu e în formatul compact (de exemplu formatul vechi, array de obiecte). */
export function decodeCompactLog(raw: unknown): GameLogRow[] | null {
  const log = raw as Partial<CompactLog> | null;
  if (!log || typeof log !== "object" || log.v !== 2 || !log.d || !Array.isArray(log.r)) return null;
  return log.r.map((row) => decodeRow(row, log.d!)).filter((row): row is GameLogRow => row !== null);
}
