// FEEDBACK_FIXES §7 / §8 — date pentru UI-ul de draft (pure, fără React): identitatea compoziției
// în cuvinte, atributele echipei, matchup-urile unui campion contra pick-urilor adversarului.

import { championsById } from "@/app/data/champions";
import type { Champion, Role } from "@/app/types/champion";
import { COMP_ATTRIBUTE_INFO, type CompAttribute } from "@/app/types/compAttributes";
import { getCrossRoleRelations, getMatchupRelations } from "./championMatchups";
import { isCompatible, readCompIdentity, type CompIdentity } from "./compIdentity";
import { getDirectOpponents } from "./compCounter";
import { getOffers } from "./championRoleAttributes";
import { contextualNeedLabel, evaluateContextualNeedStatuses } from "./contextualNeeds";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";
import { resolveRoleAssignments } from "./draftRoleResolver";
import { DAMAGE_PHASES, DAMAGE_PHASE_LABELS, describeLowDamage, getDamageDeficit, getProjectedTeamDamage } from "./teamDamage";
import { describeCrossRoleMatchup, describeMatchupDetailed, type MatchupKind } from "./matchupGrades";

type Assignments = Partial<Record<Role, string>>;

const IDENTITY_LABELS: Record<CompIdentity, string> = {
  dive: "Dive",
  poke: "Poke",
  pick: "Pick",
  "front-to-back": "Front-to-back",
  teamfight: "Teamfight",
  "protect-carry": "Protect the carry",
  "side-lane": "Side-lane (1-3-1)",
};

export type IdentitySummary = {
  /** „Dive · clear”, „No clear identity yet”. */
  label: string;
  /** 0..1, pentru bara mică. */
  strength: number;
  /** „+ Pick”: runner-up compatibil, peste prag (fără split). */
  companion: string | null;
  /** „Split: Dive / Poke” (culoarea de warning). */
  split: string | null;
};

/** Pragurile de claritate din raport (aceleași cu nota de Composition). */
function clarityLabel(strength: number): string {
  const [clear, medium] = DRAFT_THINKING_CONFIG.report.composition.strength;
  return strength >= clear ? "clear" : strength >= medium ? "medium" : "weak";
}

export function getIdentitySummary(picks: string[], assignments: Assignments): IdentitySummary {
  const reading = readCompIdentity(picks, assignments);
  if (!picks.length || !reading.dominant) {
    return { label: "No clear identity yet", strength: reading.strength, companion: null, split: null };
  }
  const runnerUp = reading.runnerUp;
  const aboveThreshold = runnerUp ? reading.signals[runnerUp] >= DRAFT_THINKING_CONFIG.identity.threshold : false;
  return {
    label: `${IDENTITY_LABELS[reading.dominant]} · ${clarityLabel(reading.strength)}`,
    strength: reading.strength,
    companion: runnerUp && aboveThreshold && !reading.split && isCompatible(reading.dominant, runnerUp) ? `+ ${IDENTITY_LABELS[runnerUp]}` : null,
    split: reading.split && runnerUp ? `Split: ${IDENTITY_LABELS[reading.dominant]} / ${IDENTITY_LABELS[runnerUp]}` : null,
  };
}

/**
 * PLAYTEST_2 C7 — cele 5 bare din panoul live, pe grupe care acoperă toate atributele din `offers` (depush și splitpush
 * nu apar la niciun campion). Ponderile sunt în `DRAFT_THINKING_CONFIG.teamAttributeBars`.
 */
export const TEAM_ATTRIBUTE_GROUPS = [
  { key: "fight", label: "Fight", attributes: ["engage", "followUp", "reliableCC", "zoneControl"] },
  { key: "protect", label: "Protect", attributes: ["peel", "disengage", "antiDive", "frontline", "sustain", "antiCC"] },
  // PLAYTEST_2 C7, după capturi: burstDamage în Damage (Jhin, Lucian, Zed ridicau doar Threat).
  { key: "threat", label: "Threat", attributes: ["dive", "backlineAccess", "pick"] },
  { key: "damage", label: "Damage", attributes: ["sustainedDamage", "burstDamage", "antiTank", "scaling"] },
  { key: "map", label: "Map", attributes: ["poke", "siege", "waveclear", "sideLanePressure", "roamPressure", "objectiveControl", "earlyPrio", "globalPressure"] },
] as const satisfies readonly { key: string; label: string; attributes: readonly CompAttribute[] }[];

export type TeamAttributeGroup = (typeof TEAM_ATTRIBUTE_GROUPS)[number]["key"];
/** Bara e plină de la această valoare (după pondere). */
const ATTRIBUTE_FULL = 10;

/** Un atribut din grup, cu suma lui pe compoziție și campionii care îl aduc. */
type TeamAttributePart = { key: CompAttribute; label: string; value: number; champions: { id: string; name: string; strength: number }[] };
export type TeamAttribute = { key: TeamAttributeGroup; label: string; value: number; parts: TeamAttributePart[] };

/** Grupa unui atribut (pentru eticheta din hover-ul pe campion). */
export function getAttributeGroupLabel(attribute: CompAttribute): string | null {
  return TEAM_ATTRIBUTE_GROUPS.find((group) => (group.attributes as readonly CompAttribute[]).includes(attribute))?.label ?? null;
}

/** C7.2 — cele mai mari `offers` ale campionului (pe rolul lui), pentru chip-urile de sub slot. */
export function getTopOffers(championId: string, role?: Role, count = 2): { key: CompAttribute; label: string; group: string | null }[] {
  const champion = championsById[championId];
  if (!champion) return [];
  return [...getOffers(champion, role)]
    .sort((a, b) => b.strength - a.strength)
    .slice(0, count)
    .map((offer) => ({ key: offer.type, label: COMP_ATTRIBUTE_INFO[offer.type]?.shortLabel ?? offer.type, group: getAttributeGroupLabel(offer.type) }));
}

function buildGroupBars(picks: string[]): TeamAttribute[] {
  const weights = DRAFT_THINKING_CONFIG.teamAttributeBars.weights;
  const contributions = new Map<CompAttribute, TeamAttributePart["champions"]>();
  for (const id of picks) {
    const champion = championsById[id];
    if (!champion) continue;
    for (const offer of getOffers(champion)) {
      const list = contributions.get(offer.type) ?? [];
      list.push({ id, name: champion.name, strength: offer.strength });
      contributions.set(offer.type, list);
    }
  }
  return TEAM_ATTRIBUTE_GROUPS.map((group) => {
    const parts = group.attributes.map((key) => {
      const champions = [...(contributions.get(key) ?? [])].sort((a, b) => b.strength - a.strength);
      return { key, label: COMP_ATTRIBUTE_INFO[key].label, value: champions.reduce((sum, entry) => sum + entry.strength, 0), champions };
    });
    const raw = parts.reduce((sum, part) => sum + part.value, 0);
    return { key: group.key, label: group.label, value: Math.max(0, Math.min(ATTRIBUTE_FULL, raw * weights[group.key])), parts };
  });
}
/** COMP_ATTRIBUTES_EXPANSION §3.3 — nevoie contextuală nesatisfăcută: chip „Needs anti-tank” (+ motivul ca tooltip). */
type TeamAttributeWarning = { id: string; label: string; reason: string };
export type TeamAttributes = { attributes: TeamAttribute[]; ad: number; ap: number; warnings: TeamAttributeWarning[] };

/**
 * Atributele echipei: cele 5 bare pe grupe (0..10, C7), plus împărțirea AD / AP din `damageProfile`
 * (mixt = jumătate-jumătate). Avertismentele de needs rămân pe atributele individuale.
 */
export function getTeamAttributes(picks: string[], enemyPicks: string[] = []): TeamAttributes {
  let ad = 0;
  let ap = 0;
  for (const id of picks) {
    const profile = championsById[id]?.damageProfile ?? [];
    const hasAd = profile.includes("AD");
    const hasAp = profile.includes("AP");
    if (hasAd && hasAp) {
      ad += 0.5;
      ap += 0.5;
    } else if (hasAd) ad += 1;
    else if (hasAp) ap += 1;
  }
  return {
    attributes: buildGroupBars(picks),
    ad,
    ap,
    warnings: [
      ...getLowDamageWarning(picks),
      ...evaluateContextualNeedStatuses(picks, enemyPicks)
        .filter((need) => need.missing > 0)
        .map((need) => ({ id: need.id, label: `Needs ${contextualNeedLabel(need)}`, reason: need.reason })),
    ],
  };
}

/**
 * PLAYTEST_1_FIXES §6 pas 2 — „Low damage early / mid game / late” de la 4 pick-uri: damage-ul echipei pe fază,
 * proiectat pe 5 roluri (rolul liber cu media lui), sub `teamDamage.lowDamageThreshold`.
 */
function getLowDamageWarning(picks: string[]): TeamAttributeWarning[] {
  if (picks.length < 4) return [];
  const damage = getProjectedTeamDamage(resolveRoleAssignments(picks, {}), (id) => championsById[id]);
  const deficit = getDamageDeficit(damage);
  const low = DAMAGE_PHASES.filter((phase) => deficit[phase] > 0);
  const label = describeLowDamage(low);
  if (!label) return [];
  const threshold = DRAFT_THINKING_CONFIG.teamDamage.lowDamageThreshold;
  const detail = low.map((phase) => `${DAMAGE_PHASE_LABELS[phase]} ${damage[phase].toFixed(0)} / ${threshold[phase]}`).join(", ");
  const projected = picks.length < 5 ? " (with an average last pick)" : "";
  return [{ id: "low-damage", label, reason: `Team damage below the bar${projected}: ${detail}` }];
}

export type ChampionMatchupLine = { label: string; reason: string; kind: MatchupKind };

/**
 * Matchup-urile de linie ale campionului contra pick-urilor adversarului (botlane 2v2), din perspectiva campionului:
 * „Countered in lane vs Fiora” + motivul.
 *
 * PLAYTEST_1_FIXES §3.2: doar pe rolurile pe care campionul le poate juca în echipa ta (`ownRoles`, primul =
 * proiectat), nu pe toate rolurile lui: Galio pe mid nu mai arată relația Galio top → Rumble top. Cu mai multe roluri
 * posibile, fiecare linie are eticheta rolului („as top: …”). Dacă rolul inamicului e doar proiectat
 * (`isEnemyRoleCertain` fals), linia adaugă „(if Rumble goes top)”.
 */
export function getChampionMatchupsVs(
  champion: Champion,
  enemyAssignments: Assignments,
  ownRoles: readonly Role[] = champion.roles,
  isEnemyRoleCertain: (championId: string) => boolean = () => true,
): ChampionMatchupLine[] {
  const lines: ChampionMatchupLine[] = [];
  const seen = new Set<string>();
  const roles = ownRoles.length ? ownRoles : champion.roles;
  for (const role of roles) {
    for (const opponent of getDirectOpponents(role, enemyAssignments)) {
      const key = `${opponent.id}:${role}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const relations = getMatchupRelations(champion.id, role, opponent.id, opponent.role);
      const prefix = roles.length > 1 ? `as ${role}: ` : "";
      const suffix = isEnemyRoleCertain(opponent.id) ? "" : ` (if ${championsById[opponent.id]?.name ?? opponent.id} goes ${opponent.role})`;
      for (const kind of ["good", "weak"] as const) {
        const relation = kind === "good" ? relations.good : relations.weak;
        if (!relation) continue;
        const line = describeMatchupDetailed(relation, kind, role);
        lines.push({ ...line, label: `${prefix}${line.label}${suffix}`, kind });
      }
    }
  }
  // PLAYTEST_1_FIXES §3.3: relațiile de luptă contra inamicilor de pe alte roluri, separat de cele de linie, pe rolul
  // proiectat.
  const ownRole = roles[0];
  if (ownRole) {
    for (const [enemyRole, enemyId] of Object.entries(enemyAssignments) as [Role, string | undefined][]) {
      if (!enemyId) continue;
      const relations = getCrossRoleRelations(champion.id, ownRole, enemyId, enemyRole);
      for (const kind of ["good", "weak"] as const) {
        const relation = relations[kind];
        if (relation) lines.push({ ...describeCrossRoleMatchup(relation, kind, enemyRole), kind });
      }
    }
  }
  return lines;
}

/** Atributele (și identitatea) dacă echipa ar lua candidatul: preview-ul din hover (§7.3). */
export function getPickPreview(picks: string[], candidateId: string, assignmentsWithCandidate: Assignments) {
  const before = getTeamAttributes(picks);
  const after = getTeamAttributes([...picks, candidateId]);
  return {
    attributes: after.attributes.map((attribute, index) => ({ ...attribute, delta: attribute.value - before.attributes[index].value })),
    identity: getIdentitySummary([...picks, candidateId], assignmentsWithCandidate),
  };
}
