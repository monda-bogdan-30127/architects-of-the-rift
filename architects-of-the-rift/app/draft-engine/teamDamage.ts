// PLAYTEST_1_FIXES §6 — damage-ul unui campion pe rol și fază, și al echipei pe fază (0–10 pe campion).
// Pasul 1: măsura (raportul `scripts/team-damage-report.ts`). Pasul 2: „Low damage” în draft (warning-ul din
// draftInsights și nevoia AI-ului la pick-urile 4–5, `getCompCompletenessGate`). Pasul 3: termenul din totalul
// fazelor în simulare (getDamagePhaseTerms, computePhaseBreakdown).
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

// used by scripts/team-damage-report.ts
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
function getDamagePhaseFactor(champion: Champion, role: Role, phase: DamagePhase): number {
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

// used by scripts/team-damage-report.ts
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

const roleExpected = new Map<string, number>();
/** Damage-ul așteptat pe un rol încă liber: media pe campionii care joacă rolul (calculată o dată). */
export function getRoleExpectedDamage(role: Role, phase: DamagePhase): number {
  const key = `${role}:${phase}`;
  const cached = roleExpected.get(key);
  if (cached !== undefined) return cached;
  const values = champions.filter((champion) => champion.roles.includes(role)).map((champion) => getChampionDamage(champion, role, phase));
  const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  roleExpected.set(key, mean);
  return mean;
}

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];

/**
 * Damage-ul echipei pe fază, proiectat pe 5 roluri: rolurile asignate cu campionul lor, cele libere cu media rolului.
 * La 5 pick-uri e chiar `getTeamDamage`.
 */
export function getProjectedTeamDamage(assignments: Partial<Record<Role, string>>, byId: (id: string) => Champion | undefined): Record<DamagePhase, number> {
  const total = getTeamDamage(assignments, byId);
  for (const role of ROLES) {
    const championId = assignments[role];
    if (championId && byId(championId)) continue;
    for (const phase of DAMAGE_PHASES) total[phase] += getRoleExpectedDamage(role, phase);
  }
  return total;
}

/** Cât lipsește pe fiecare fază până la pragul de „Low damage” (0 = peste prag). */
export function getDamageDeficit(damage: Record<DamagePhase, number>): Record<DamagePhase, number> {
  const threshold = DRAFT_THINKING_CONFIG.teamDamage.lowDamageThreshold;
  return { early: Math.max(0, threshold.early - damage.early), mid: Math.max(0, threshold.mid - damage.mid), late: Math.max(0, threshold.late - damage.late) };
}

/**
 * Pasul 3 (simulare): damage-ul echipei pe fază cu max(bază, fază) pe campion — curba pe faze poate doar ajuta.
 * Compozițiile de scaling sunt deja slabe în early prin puterea pe faze a campionilor (getTeamChampionPhasePower),
 * deci „Low damage” din simulare lovește doar lipsa reală de damage (tancuri, campioni fără damage), nu de două ori.
 */
function getSimTeamDamage(assignments: Partial<Record<Role, string>>, byId: (id: string) => Champion | undefined | null): Record<DamagePhase, number> {
  const total: Record<DamagePhase, number> = { early: 0, mid: 0, late: 0 };
  for (const [role, championId] of Object.entries(assignments) as [Role, string | undefined][]) {
    const champion = championId ? byId(championId) : undefined;
    if (!champion) continue;
    const base = getChampionBaseDamage(champion, role).value;
    for (const phase of DAMAGE_PHASES) total[phase] += Math.max(base, getChampionDamage(champion, role, phase));
  }
  return total;
}

/**
 * Termenul din totalul fazei în simulare (≤ 0), doar pe fazele cu „Low damage” în draft (aceeași etichetă ca warning-ul):
 * − damagePhaseScale × (simDamageThreshold − damage-ul fără curbă de scaling), plafonat la damagePhaseCap.
 */
export function getDamagePhaseTerms(assignments: Partial<Record<Role, string>>, byId: (id: string) => Champion | undefined | null): Record<DamagePhase, number> {
  const CFG = DRAFT_THINKING_CONFIG.teamDamage;
  const labelDeficit = getDamageDeficit(getTeamDamage(assignments, (id) => byId(id) ?? undefined));
  const simDamage = getSimTeamDamage(assignments, byId);
  const term = (phase: DamagePhase) =>
    labelDeficit[phase] > 0 ? -Math.min(CFG.damagePhaseCap, Math.max(0, CFG.simDamageThreshold[phase] - simDamage[phase]) * CFG.damagePhaseScale) : 0;
  return { early: term("early"), mid: term("mid"), late: term("late") };
}

export const DAMAGE_PHASE_LABELS: Record<DamagePhase, string> = { early: "early", mid: "mid game", late: "late" };

/**
 * §6.3.3 — nota din pilonul Composition: „Low damage until late (Galio, 3 tanks)”. Campionii cu damage de bază
 * ≤ lowDamageChampionMax; cei de pe top / jungle / support cu frontline sunt numărați („3 tanks”), ceilalți numiți.
 * `simActive`: termenul din simulare e activ (doar atunci scade nota); altfel slăbiciunea e a curbei de scaling.
 */
export function getLowDamageReport(
  assignments: Partial<Record<Role, string>>,
  byId: (id: string) => Champion | undefined | null,
): { note: string; reason: string; simActive: boolean } | null {
  const CFG = DRAFT_THINKING_CONFIG.teamDamage;
  const lookup = (id: string) => byId(id) ?? undefined;
  const damage = getTeamDamage(assignments, lookup);
  const deficit = getDamageDeficit(damage);
  const label = describeLowDamage(DAMAGE_PHASES.filter((phase) => deficit[phase] > 0));
  if (!label) return null;
  const named: string[] = [];
  let tanks = 0;
  for (const role of ROLES) {
    const champion = assignments[role] ? lookup(assignments[role]!) : undefined;
    if (!champion || getChampionBaseDamage(champion, role).value > CFG.lowDamageChampionMax) continue;
    const tank = role !== "mid" && role !== "adc" && offerStrength(getOffers(champion, role), "frontline") > 0;
    if (tank) tanks += 1;
    else named.push(champion.name);
  }
  if (tanks === 1) named.push("1 tank");
  else if (tanks > 1) named.push(`${tanks} tanks`);
  const terms = getDamagePhaseTerms(assignments, byId);
  const simActive = DAMAGE_PHASES.some((phase) => terms[phase] < 0);
  const bar = DAMAGE_PHASES.filter((phase) => deficit[phase] > 0)
    .map((phase) => `${DAMAGE_PHASE_LABELS[phase]} ${Math.round(damage[phase])} / ${CFG.lowDamageThreshold[phase]}`)
    .join(", ");
  return {
    note: named.length ? `${label} (${named.join(", ")})` : label,
    reason: simActive
      ? `Not enough damage to force fights or close the game: ${bar}`
      : `Comes from the power curve (scaling or early picks), already in phase power: ${bar}`,
    simActive,
  };
}

/** „Low damage early” / „Low damage mid game” / „Low damage until late” (early + mid). */
export function describeLowDamage(phases: DamagePhase[]): string | null {
  if (!phases.length) return null;
  if (phases.length === 3) return "Low damage in every phase";
  if (phases.length === 2 && phases.includes("early") && phases.includes("mid")) return "Low damage until late";
  return `Low damage ${phases.map((phase) => DAMAGE_PHASE_LABELS[phase]).join(" and ")}`;
}
