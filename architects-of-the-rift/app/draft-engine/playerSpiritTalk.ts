// SPIRIT_VOLATILITY §7 — discuția managerului („TALK”): o dată pe split pentru fiecare jucător al userului, din SPIRIT LOG
// sau din dialogul de slump. Pe durata unei serii nu se ajunge aici (seria e blocată, DRAFT_LOCK). Efectul e în
// computeTalk (playerSpiritEngine); aici doar citirea și salvarea.

import { players } from "@/app/data/players";
import { getCurrentSplit } from "@/app/utils/splitHistoryStorage";
import { computeTalk } from "./playerSpiritEngine";
import { applySpiritDeltas, emptySpiritStatus, readSpiritStore, SPIRIT_INITIAL_VALUE } from "./playerSpiritStorage";

/** Discuția din split-ul curent e încă nefolosită. */
export function canTalk(playerId: string): boolean {
  return readSpiritStore().status[playerId]?.talkedSplit !== getCurrentSplit();
}

/** Folosește discuția (dacă e disponibilă) și anunță UI-ul. */
export function talkToPlayer(playerId: string): void {
  const player = players.find((entry) => entry.id === playerId);
  if (!player || !canTalk(playerId)) return;
  const store = readSpiritStore();
  const result = computeTalk(
    player,
    store.spirits[playerId] ?? SPIRIT_INITIAL_VALUE,
    store.status[playerId] ?? emptySpiritStatus(),
    getCurrentSplit(),
  );
  applySpiritDeltas(
    [{
      playerId,
      events: result.events,
      newSpiritValue: result.newValue,
      newStreaks: store.streaks[playerId] ?? { offComfortGames: 0, seriesWins: 0, seriesLosses: 0 },
      newStatus: result.newStatus,
    }],
    false,
  );
  window.dispatchEvent(new Event("rift-spirit-updated"));
}
