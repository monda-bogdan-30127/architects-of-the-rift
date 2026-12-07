// PLAYTEST_1_FIXES §6 — damage-ul unui campion pe rol și fază, și al echipei pe fază (0–10 pe campion).
// Pasul 1: doar măsura (raportul `scripts/team-damage-report.ts`); fără efecte pe draft sau pe simulare.
//
// Damage de bază: max(burstDamage, sustainedDamage, poke) din offers pe rol (× 2, deci 0–10), + restDamageShare × restul;
// fără niciun offer de damage, fallback pe rol. Curba pe faze: profilul de scaling (`power` pe fază) relativ la media
// rolului, plus earlyPrio (mai mult în early) și scaling din offers (mai mult în late).

import { champions } from "@/app/data/champions";
import type { Champion, ChampionOffer, Role } from "@/app/types/champion";
import { getOffers } from "./championRoleAttributes";
import { getChampionRoleProfile } from "./championProfileSystem";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";

export type DamagePhase = "early" | "mid" | "late";
export const DAMAGE_PHASES: DamagePhase[] = ["early", "mid", "late"];

const offerStrength = (offers: ChampionOffer[], type: ChampionOffer["type"]) => offers.find((entry) => entry.type === type)?.strength ?? 0;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Damage-ul de bază pe rol (0–10), fără fază; `fromOffers` = false când s-a folosit fallback-ul de rol. */
export function getChampionBaseDamage(champion: Champion, role: Role): { value: number; fromOffers: boolean } {
  const CFG = DRAFT_THINKING_CONFIG.teamDamage;
  const offers = getOffers(champion, role);
  const parts = [offerStrength(offers, "burstDamage"), offerStrength(offers, "sustainedDamage"), offerStrength(offers, "poke")].map((s) => s * 2);
  const best = Math.max(...parts);
  if (best <= 0) return { value: CFG.roleFallback[role], fromOffers: false };
  const rest = parts.reduce((sum, value) => sum + value, 0) - best;
  return { value: clamp(best + CFG.restDamageShare * rest, 0, 10), fromOffers: true };
}

const rolePhasePowerMean = new Map<string, number>();
/** Media `scaling[faza].power` pe campionii care joacă rolul (calculată o dată). */
function getRolePhasePowerMean(role: Role, phase: DamagePhase): number {
  const key = `${role}:${phase}`;
  const cached = rolePhasePowerMean.get(key);
  if (cached !== undefined) return cached;
  const values = champions.filter((champion) => champion.roles.includes(role)).map((champion) => getChampionRoleProfile(champion, role)?.scaling[phase].power ?? 5);
  const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  rolePhasePowerMean.set(key, mean);
  return mean;
}

/** Multiplicatorul fazei: scaling-ul profilului relativ la rol + earlyPrio / scaling din offers. */
export function getDamagePhaseFactor(champion: Champion, role: Role, phase: DamagePhase): number {
  const CFG = DRAFT_THINKING_CONFIG.teamDamage;
  const offers = getOffers(champion, role);
  const earlyPrio = offerStrength(offers, "earlyPrio");
  const scaling = offerStrength(offers, "scaling");
  const power = getChampionRoleProfile(champion, role)?.scaling[phase].power ?? 5;
  const relative = power - getRolePhasePowerMean(role, phase);
  const offerShift =
    phase === "early" ? CFG.earlyPrioWeight * earlyPrio - CFG.scalingEarlyPenalty * scaling
    : phase === "late" ? CFG.scalingWeight * scaling - CFG.earlyPrioLatePenalty * earlyPrio
    : -CFG.scalingMidPenalty * scaling;
  return clamp(1 + CFG.phasePowerWeight * relative + offerShift, CFG.phaseFactorMin, CFG.phaseFactorMax);
}

/** Damage-ul campionului pe rol și fază, 0–10. */
export function getChampionDamage(champion: Champion, role: Role, phase: DamagePhase): number {
  return clamp(getChampionBaseDamage(champion, role).value * getDamagePhaseFactor(champion, role, phase), 0, 10);
}

/** Damage-ul echipei pe fiecare fază: suma pe rolurile asignate. */
export function getTeamDamage(assignments: Partial<Record<Role, string>>, byId: (id: string) => Champion | undefined): Record<DamagePhase, number> {
  const total: Record<DamagePhase, number> = { early: 0, mid: 0, late: 0 };
  for (const [role, championId] of Object.entries(assignments) as [Role, string | undefined][]) {
    const champion = championId ? byId(championId) : undefined;
    if (!champion) continue;
    for (const phase of DAMAGE_PHASES) total[phase] += getChampionDamage(champion, role, phase);
  }
  return total;
}
