import type { Champion, Role } from "@/app/types/champion";
import type { TeamDraftEvaluation } from "./draftTypes";
import {
  ENCHANT_SUPPORT_IDS,
  SELF_SUFFICIENT_CARRY_IDS,
  getCarryArchetype,
  getCarrySelfProtectionScore,
  getSupportArchetype,
} from "./draftArchetypes";

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function getCarryProtectionDemandScore(champion: Champion | null) {
  if (!champion || !champion.roles.includes("adc")) return 0;
  const archetype = getCarryArchetype(champion.id);
  const selfProtection = getCarrySelfProtectionScore(champion);

  let baseDemand = 4.6;
  if (archetype === "hard-protect") baseDemand = 8.8;
  else if (archetype === "lane-prio") baseDemand = 5.8;
  else if (archetype === "dive-follow") baseDemand = 5.2;
  else if (archetype === "self-sufficient") baseDemand = 4.2;

  return clamp(baseDemand - selfProtection * 1.05, 1.4, 9.2);
}

export function inferCarryNeedPenalty(args: {
  candidate: Champion;
  allyChampionIds: string[];
  evaluation: TeamDraftEvaluation;
  championById: (championId: string) => Champion | null;
}) {
  const { candidate, allyChampionIds, evaluation, championById } = args;
  const carryChampions = allyChampionIds
    .map(championById)
    .filter((champion): champion is Champion => champion !== null && champion.roles.includes("adc"));

  if (candidate.roles.includes("adc")) carryChampions.push(candidate);
  if (carryChampions.length === 0) return 0;

  const demand = Math.max(...carryChampions.map((champion) => getCarryProtectionDemandScore(champion)));
  if (demand <= 3.2 && SELF_SUFFICIENT_CARRY_IDS.has(candidate.id)) return 0;

  const supply = evaluation.protectionScore + evaluation.antiDiveScore + evaluation.frontlineScore;
  const penaltyBase = clamp((demand + 4.5 - supply) * 0.4, 0, 5.4);

  const supportIds = allyChampionIds.filter((championId) => championById(championId)?.roles.includes("support") ?? false);
  const supportChampion = supportIds[0] ? championById(supportIds[0]) : null;
  const candidateSelfProtection = getCarrySelfProtectionScore(candidate);

  let penalty = penaltyBase;
  if (candidate.roles.includes("adc")) penalty -= candidateSelfProtection * 0.45;
  if (supportChampion && !ENCHANT_SUPPORT_IDS.has(supportChampion.id) && demand >= 5.8) {
    penalty += 0.85;
  }

  return clamp(penalty, 0, 6);
}

export function getBotLaneArchetypeFit(args: {
  championIds: string[];
  championById: (championId: string) => Champion | null;
  /** Rolurile rezolvate (`resolveRoleAssignments`) — corect și pentru flex (Seraphine, Senna). */
  assignments?: Partial<Record<Role, string>>;
}) {
  const fromRole = (role: Role) => {
    const championId = args.assignments?.[role];
    return championId ? args.championById(championId) : null;
  };
  const fromRoles = (role: Role) =>
    args.championIds.map(args.championById).find((champion): champion is Champion => champion !== null && champion.roles.includes(role)) ?? null;
  const adcChampion = args.assignments ? fromRole("adc") : fromRoles("adc");
  const supportChampion = args.assignments ? fromRole("support") : fromRoles("support");

  if (!adcChampion || !supportChampion) return 5;

  const carryType = getCarryArchetype(adcChampion.id);
  const supportType = getSupportArchetype(supportChampion.id);

  if (carryType === "hard-protect") {
    if (supportType === "peel-enchant") return 9.2;
    if (supportType === "hard-engage") return 5.2;
    if (supportType === "roaming-playmaker") return 4.4;
  }

  if (carryType === "self-sufficient") {
    const selfProtection = getCarrySelfProtectionScore(adcChampion);
    if (supportType === "roaming-playmaker" || supportType === "lane-enabler") return selfProtection >= 3 ? 8.9 : 8.4;
    if (supportType === "hard-engage") return selfProtection >= 3 ? 7.8 : 7.4;
  }

  if (carryType === "dive-follow") {
    if (supportType === "hard-engage") return 9.1;
    if (supportType === "roaming-playmaker") return 7.8;
  }

  if (carryType === "lane-prio") {
    if (supportType === "lane-enabler") return 8.8;
    if (supportType === "hard-engage") return 8.2;
  }

  return 6.4;
}

