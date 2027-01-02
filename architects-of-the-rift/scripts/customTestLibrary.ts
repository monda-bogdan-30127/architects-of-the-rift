// TRAITS_FROM_POOL „Actualizare (29 dec)” — biblioteca de test cu jucători creați pentru inventarul trait-urilor:
// 24 de jucători (câte ~5 pe rol), stats cu dispersie ±10 în jurul unui nivel 55–90 (ca un profil făcut în formular),
// 5–8 campioni de pe rol la B sau mai bun (SS / S / A / B amestecate) și 0–3 campioni la C / D. Construiți ca în
// Player Creator (`searchProfile`, apoi `buildCustomPlayer`), cu trait-urile automate (`deriveCustomPlayerTraits`).
// Determinist (seed fix).

import { champions } from "@/app/data/champions";
import type { Role } from "@/app/types/champion";
import type { Player, PlayerStats } from "@/app/types/player";
import { STAT_KEYS, searchProfile } from "@/app/utils/customPlayerSeed";
import { buildCustomPlayer, deriveCustomPlayerTraits, masteryPool, type CustomGrade, type CustomPlayerDefinition } from "@/app/utils/customPlayers";

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const STRONG: CustomGrade[] = ["SS", "S", "A", "A", "B", "B"];
const WEAK: CustomGrade[] = ["C", "C", "D"];

export function buildTestCustomDefinitions(count = 24): CustomPlayerDefinition[] {
  let state = 20261229;
  const random = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  return Array.from({ length: count }, (_, index) => {
    const role = ROLES[index % ROLES.length];
    const ofRole = champions.filter((champion) => champion.roles.includes(role)).map((champion) => champion.id);
    const shuffled = [...ofRole].sort((a, b) => a.localeCompare(b)).sort(() => random() - 0.5);
    const strongCount = 5 + Math.floor(random() * 4);
    const weakCount = Math.floor(random() * 4);
    const masteries: Record<string, CustomGrade> = {};
    shuffled.slice(0, strongCount).forEach((id) => (masteries[id] = pick(STRONG)));
    shuffled.slice(strongCount, strongCount + weakCount).forEach((id) => (masteries[id] = pick(WEAK)));
    const level = 55 + random() * 35;
    const target = Object.fromEntries(STAT_KEYS.map((key) => [key, Math.max(10, Math.min(99, Math.round(level + (random() - 0.5) * 20)))])) as PlayerStats;
    const { seed, primaryAdjustments } = searchProfile(role, masteryPool(masteries), target);
    return {
      id: `custom-inventory${index}`,
      name: `Test ${index + 1}`,
      role,
      nationalities: ["KR"],
      targetStats: target,
      seed,
      primaryAdjustments,
      masteries,
      createdAt: index,
    };
  });
}

/** Jucătorii din biblioteca de test, cu trait-urile automate (față de referința simulării). */
export function buildTestCustomPlayers(definitions = buildTestCustomDefinitions()): Player[] {
  return definitions.map((definition) => {
    const player = buildCustomPlayer(definition);
    deriveCustomPlayerTraits(player);
    return player;
  });
}

/** Câți campioni de pe rol are la B sau mai bun (pentru raport). */
export const strongChampionCount = (definition: CustomPlayerDefinition) =>
  Object.entries(definition.masteries).filter(([id, grade]) => ["SS", "S", "A", "B"].includes(grade) && champions.find((champion) => champion.id === id)?.roles.includes(definition.role)).length;
