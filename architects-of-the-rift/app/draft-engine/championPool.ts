import type { Champion } from "@/app/types/champion";
import {
  buildChampionRegistry,
  getRegisteredChampions,
} from "./championRegistry";

let cachedChampions: Champion[] = [];
let cachedChampionMap = new Map<string, Champion>();

function refreshChampionCache() {
  buildChampionRegistry();
  cachedChampions = getRegisteredChampions();
  cachedChampionMap = new Map(cachedChampions.map((champion) => [champion.id, champion]));
}

refreshChampionCache();

export function getChampionMap(): Map<string, Champion> {
  return cachedChampionMap;
}

