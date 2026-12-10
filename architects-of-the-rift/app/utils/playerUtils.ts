import type { PlayerStats } from "@/app/types/player";
import type { ChampionPlayerScaling } from "@/app/types/champion";

/** OVR-ul afișat: media simplă a celor 6 statistici, rotunjită (aceeași cifră ca pe ecranul de draft). */
export function calculateOverall(stats: PlayerStats): number {
  return Math.round((stats.mec + stats.mac + stats.tfg + stats.clt + stats.con + stats.iq) / 6);
}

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
  // RP_9_FROM_87: 9 RP de la 87 OVR (OVR-ul afișat), în loc de scorul ponderat ≥ 9,0.
  if (calculateOverall(stats) >= 87) return 9;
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
