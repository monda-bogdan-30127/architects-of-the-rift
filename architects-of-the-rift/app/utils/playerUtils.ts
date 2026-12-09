import type { PlayerStats } from "@/app/types/player";
import type { ChampionPlayerScaling } from "@/app/types/champion";

export function calculateRosterPoints(stats: PlayerStats): number {
  const normalize = (value: number) => value / 10;

  const score =
    (normalize(stats.mec) * 1.2 +
      normalize(stats.mac) * 1.1 +
      normalize(stats.tfg) * 1.2 +
      normalize(stats.clt) * 1.0 +
      normalize(stats.con) * 1.1 +
      normalize(stats.iq) * 1.0) /
    6.6;

  // NEW_PLAYERS_2027 §5: praguri în loc de rotunjire (rotunjirea dădea prea mulți jucători de 8 și 9).
  if (score >= 9.0) return 9;
  if (score >= 7.8) return 8;
  if (score >= 6.5) return 7;
  return 6;
}

export function calculateChampionFit(
  playerStats: PlayerStats,
  scaling?: ChampionPlayerScaling
): number {
  if (!scaling) {
    return 0;
  }

  let score = 0;

  if (scaling.mec) score += playerStats.mec * scaling.mec;
  if (scaling.mac) score += playerStats.mac * scaling.mac;
  if (scaling.tfg) score += playerStats.tfg * scaling.tfg;
  if (scaling.clt) score += playerStats.clt * scaling.clt;
  if (scaling.con) score += playerStats.con * scaling.con;
  if (scaling.iq) score += playerStats.iq * scaling.iq;

  return Number(score.toFixed(2));
}
