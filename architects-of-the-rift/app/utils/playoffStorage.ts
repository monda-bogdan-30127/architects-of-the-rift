import type { FinalsMvpResult } from "./playoffTypes";
import { safeSetItem, readStorageItem } from "./safeStorage";

export const PLAYOFF_CHAMPION_KEY = "rift-playoff-champion";
export const PLAYOFF_MVP_KEY = "rift-finals-mvp";

export function savePlayoffChampion(teamName: string): boolean {
  if (typeof window === "undefined") return false;
  return safeSetItem(PLAYOFF_CHAMPION_KEY, teamName);
}

export function saveFinalsMvp(finalsMvp: FinalsMvpResult): boolean {
  if (typeof window === "undefined") return false;
  return safeSetItem(PLAYOFF_MVP_KEY, JSON.stringify(finalsMvp));
}

// PLAYTEST_1_FIXES §1 / §7 — ultima rundă de playoff confirmată (Continue în dialog), pe regiune și split (indexul):
// 0 = niciuna, apoi numărul rundei din bracket (formatul vechi: 1 = sferturile, 2 = semifinalele). Finala se confirmă
// prin arhivarea split-ului (rift-split-history).
const playoffAckKey = (region: string, split: number) => `rift-playoff-ack-${region}-${split}`;

export function getPlayoffAck(region: string, split: number): number {
  if (typeof window === "undefined") return 0;
  const value = Number(readStorageItem(playoffAckKey(region, split)));
  return Number.isFinite(value) ? value : 0;
}

/** false = confirmarea nu s-a salvat (memoria plină): dialogul rundei rămâne deschis. */
export function setPlayoffAck(region: string, split: number, round: number): boolean {
  if (typeof window === "undefined") return false;
  if (round <= getPlayoffAck(region, split)) return true;
  return safeSetItem(playoffAckKey(region, split), String(round));
}
