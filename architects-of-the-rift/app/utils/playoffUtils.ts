import { players } from "@/app/data/players";
import { readGameLog, splitKey } from "@/app/draft-engine/gameLogStorage";
import { getCurrentSplitInfo } from "./splitHistoryStorage";
import type { FinalsMvpResult } from "./playoffTypes";

/** §10.1: Finals MVP = nota medie cea mai mare în Grand Final (`finalSeriesId`), din echipa campioană. */
export function getTeamFinalsMvpCandidate(
  teamSlug: string,
  teamName: string,
  finalSeriesId?: string
): FinalsMvpResult | null {
  // PLAYTEST_1_FIXES §9 / §10: playoff-ul split-ului curent, din jurnalul de joc; doar Grand Final, când e dată.
  const { year, split } = getCurrentSplitInfo();
  const current = splitKey(year, split);
  const logs = readGameLog().filter(
    (log) =>
      log.teamSlug === teamSlug &&
      log.stage === "playoff" &&
      log.competition.type === "league" &&
      splitKey(log.year, log.split) === current &&
      (!finalSeriesId || log.seriesId === finalSeriesId)
  );

  if (logs.length === 0) {
    return null;
  }

  const grouped = new Map<string, number[]>();

  for (const log of logs) {
    const current = grouped.get(log.playerId) ?? [];
    current.push(log.score);
    grouped.set(log.playerId, current);
  }

  let bestPlayerId: string | null = null;
  let bestAverage = -1;

  for (const [playerId, scores] of grouped.entries()) {
    if (scores.length === 0) continue;

    const average =
      scores.reduce((sum, value) => sum + value, 0) / scores.length;

    if (average > bestAverage) {
      bestAverage = average;
      bestPlayerId = playerId;
    }
  }

  if (!bestPlayerId) {
    return null;
  }

  const player = players.find((entry) => entry.id === bestPlayerId);

  return {
    playerId: bestPlayerId,
    playerName: player?.name ?? "Player Name",
    team: teamName,
    grade: Number(bestAverage.toFixed(2)),
  };
}