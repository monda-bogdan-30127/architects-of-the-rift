// FEEDBACK_FIXES §7 / §8 — date pentru UI-ul de draft (pure, fără React): identitatea compoziției
// în cuvinte, atributele echipei, matchup-urile unui campion contra pick-urilor adversarului.

import { championsById } from "@/app/data/champions";
import type { Champion, Role } from "@/app/types/champion";
import { COMP_ATTRIBUTE_INFO, type CompAttribute } from "@/app/types/compAttributes";
import { getCrossRoleRelations, getMatchupRelations } from "./championMatchups";
import { isCompatible, readCompIdentity, type CompIdentity } from "./compIdentity";
import { getDirectOpponents } from "./compCounter";
import { buildCompVector } from "./draftEvaluator";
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

/** Cele 6 atribute din panoul live (§7.2). */
export const TEAM_ATTRIBUTE_KEYS: CompAttribute[] = ["engage", "peel", "frontline", "dive", "poke", "waveclear"];
/** Un atribut e „plin” (bara întreagă) de la această sumă de `offers` pe compoziție. */
const ATTRIBUTE_FULL = 10;

export type TeamAttribute = { key: CompAttribute; label: string; value: number };
/** COMP_ATTRIBUTES_EXPANSION §3.3 — nevoie contextuală nesatisfăcută: chip „Needs anti-tank” (+ motivul ca tooltip). */
export type TeamAttributeWarning = { id: string; label: string; reason: string };
export type TeamAttributes = { attributes: TeamAttribute[]; ad: number; ap: number; warnings: TeamAttributeWarning[] };

/**
 * Atributele echipei (0..10): suma `offers` pe compoziție (vectorul din evaluator), plafonată la 10,
 * plus împărțirea AD / AP din `damageProfile` (mixt = jumătate-jumătate).
 */
export function getTeamAttributes(picks: string[], enemyPicks: string[] = []): TeamAttributes {
  const vector = buildCompVector(picks) as unknown as Record<string, number>;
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
    attributes: TEAM_ATTRIBUTE_KEYS.map((key) => ({
      key,
      label: COMP_ATTRIBUTE_INFO[key].shortLabel,
      value: Math.max(0, Math.min(ATTRIBUTE_FULL, vector[key] ?? 0)),
    })),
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
