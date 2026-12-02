// COMP_ATTRIBUTES_EXPANSION §2 — cererea de resurse a unui campion pe un rol (gold, XP, atenția junglerului).
// 5 hyper carry · 4 carry · 3 neutru · 2 weakside · 1 nu vrea resurse. Lipsa valorii = 3 (neutru): cu 3 peste
// tot, nimic din ce depinde de ea nu se activează.

import { championsById } from "@/app/data/champions";
import type { Role } from "@/app/types/champion";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";
import { ROLE_ORDER } from "./draftTypes";

export const NEUTRAL_RESOURCE_DEMAND = 3;

export function getResourceDemand(championId: string, role: Role | null | undefined): number {
  if (!role) return NEUTRAL_RESOURCE_DEMAND;
  return championsById[championId]?.roleData[role]?.resourceDemand ?? NEUTRAL_RESOURCE_DEMAND;
}

const ATTRS = DRAFT_THINKING_CONFIG.attributes;

/** Carry-urile care vor gold (cerere ≥ highDemandMin) dintr-o compoziție (rol → campion), în ordinea rolurilor. */
export function getHighDemandPicks(assignments: Partial<Record<Role, string>>): { championId: string; role: Role }[] {
  return ROLE_ORDER.flatMap((role) => {
    const championId = assignments[role];
    return championId && getResourceDemand(championId, role) >= ATTRS.highDemandMin ? [{ championId, role }] : [];
  });
}

/**
 * PLAYTEST_1_FIXES §3.1 — câte carry-uri care vor gold, cu junglerul × jungleConflictWeight (are camp-urile lui).
 */
export function weightedCarryCount(picks: { role: Role }[]): number {
  return picks.reduce((sum, pick) => sum + (pick.role === "jungle" ? ATTRS.jungleConflictWeight : 1), 0);
}

/** Cât sunt carry-urile peste `maxHighDemand` (0 = fără conflict; poate fi fracționar, cu junglerul). */
export function getResourceConflictExcess(assignments: Partial<Record<Role, string>>): number {
  return Math.max(0, weightedCarryCount(getHighDemandPicks(assignments)) - ATTRS.maxHighDemand);
}

/** §3.1 — factorul de atenție al junglerului pentru un laner cu cerere mare (1 = neutru). */
export function getJunglerFocusFactor(assignments: Partial<Record<Role, string>>, lanerRole: Role): number {
  const jungler = assignments.jungle;
  const laner = assignments[lanerRole];
  if (!jungler || !laner || lanerRole === "jungle" || getResourceDemand(laner, lanerRole) < ATTRS.highDemandMin) return 1;
  const demand = getResourceDemand(jungler, "jungle");
  if (demand >= ATTRS.highDemandMin) return ATTRS.farmJunglerFocusFactor;
  if (demand <= ATTRS.weaksideMax) return ATTRS.enablerJunglerFocusFactor;
  return 1;
}

/** §2.2 — „Resource conflict: 3 carries want gold (Jayce, Azir, Kalista)”. */
export function describeResourceConflict(picks: { championId: string }[]): string {
  const names = picks.map((entry) => championsById[entry.championId]?.name ?? entry.championId);
  return `Resource conflict: ${picks.length} carries want gold (${names.join(", ")})`;
}
