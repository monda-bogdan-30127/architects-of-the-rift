// ═══════════════════════════════════════════════════════════════════════════
// Draft Plan System (Upgrade 12 — Block A)
//
// Before the first pick, AI chooses a comp plan based on:
//   1. Current meta (which OP champions exist in each role)
//   2. Own team's signature champions (plan must fit player pool)
//   3. User weakness history (champions user loses on get prioritized)
//   4. User ban/pick patterns (plan AI can execute around user's bans)
//
// The plan then gives bonus/penalty to picks that align/deviate from it.
//
// Plans available:
//   - dive         (engage + follow-up + burst)
//   - poke         (range + disengage + waveclear)
//   - pick         (CC chain + burst + roam)
//   - front-to-back (tank frontline + ADC peel + sustained)
//   - teamfight    (AoE + engage + late game)
//   - protect-carry (hyperscale carry + full peel shell)
//
// NEW FILE: place in app/draft-engine/draftPlanSystem.ts
// ═══════════════════════════════════════════════════════════════════════════

import { champions } from "@/app/data/champions";
import { players } from "@/app/data/players";
import type { Champion, Role } from "@/app/types/champion";
import type { ActiveDraftSeries, DraftGameState, DraftSave, Side } from "./draftTypes";
import { ROLE_ORDER } from "./draftTypes";
import { getChampionRoleProfile } from "./championProfileSystem";
import { COMP_COUNTER_MATRIX, getCandidateIdentityFit, getIdentityTags, readCompIdentity, type CompIdentity } from "./compIdentity";
import { getMetaPriorityScore } from "./draftEvaluator";
import { getPlayerChampionHistoryMetrics } from "./playerHistoryEvaluator";
import { resolveRoleAssignments } from "./draftRoleResolver";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";
import { getSeasonEnemyIdentityFactor } from "./seasonThreatSystem";
import { getComboPartners, getPairDependency } from "./pairPriority";

const playersById = new Map(players.map((p) => [p.id, p]));

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

// ─── Plan types ──────────────────────────────────────────────────────────────

/**
 * Planul AI = o identitate de compoziție (DRAFT_THINKING §3: aceleași valori ca
 * `CompIdentity`). Nu e `DraftPlanType` din draftTypes.ts (secure-power, protect-blind…).
 */
export type DraftPlanType = CompIdentity;

export type DraftPlan = {
  type: DraftPlanType;
  confidence: number; // 0-1: how strongly to enforce this plan
  reasoning: string[];
  /** DRAFT_THINKING §4: primul pick propriu, în jurul căruia e construit planul. */
  anchorChampionId?: string;
  /** Primul pick propriu a fost un priority pick (ancora cântărește mai mult). */
  anchorIsPriority?: boolean;
  /** Planul e blocat de la acest pick propriu încolo (3). */
  lockedAtPick?: number;
};

const PLAN = DRAFT_THINKING_CONFIG.plan;

// used by scripts/draft-scenarios.ts
/**
 * §4.2 / FEEDBACK_FIXES §11 — primul pick propriu e „priority pick” doar dacă e contestat: meta ≥ 7.5.
 * Mastery-ul SS/S și favoritul de sezon țin de comfort (ce vrea echipa), nu de priority.
 */
export function isPriorityPick(championId: string, role: Role | null, partnerAvailable?: (partnerId: string) => boolean): boolean {
  const champion = champions.find((entry) => entry.id === championId);
  if (!champion) return false;
  // DUO_PRIORITY_AND_FEARLESS §2.4: o piesă de combo (dependență ≥ 0.5) fără partener nu ancorează planul.
  if (partnerAvailable && role && getPairDependency(champion, role) >= DRAFT_THINKING_CONFIG.pair.conserveMinDependency) {
    const partners = getComboPartners(championId, role);
    if (partners.length && !partners.some((entry) => partnerAvailable(entry.partnerId))) return false;
  }
  return getMetaPriorityScore(champion, role) >= PLAN.priorityMetaMin;
}

// ─── Plan scoring ────────────────────────────────────────────────────────────

/** Cât de bine se potrivește un campion cu planul (−3..+3) — o singură sursă: compIdentity.ts. */
function scoreChampionForPlan(
  champion: Champion,
  role: Role | null,
  plan: DraftPlanType
): number {
  return getCandidateIdentityFit(champion, role, plan);
}

/**
 * Check how many OP (high meta priority) champions each plan has access to.
 * Plans without access to OP champions get lower confidence.
 */
function getMetaCoverageForPlan(plan: DraftPlanType, availableChampions: Champion[]): number {
  let opCount = 0;
  for (const champ of availableChampions) {
    const meta = getMetaPriorityScore(champ);
    if (meta < 6) continue;
    const fit = scoreChampionForPlan(champ, null, plan);
    if (fit >= 2) opCount += 1;
  }
  return clamp(opCount / 4, 0, 1); // 4+ OP champions = full coverage
}

/**
 * Check how well the team's roster fits each plan based on player signatures.
 * A team whose ADC is Zeri main fits dive/poke better than front-to-back.
 */
function getRosterFitForPlan(
  plan: DraftPlanType,
  roster: Partial<Record<Role, string>>
): number {
  let fitSum = 0;
  let count = 0;

  for (const role of ROLE_ORDER) {
    const playerId = roster[role];
    if (!playerId) continue;
    const player = playersById.get(playerId);
    if (!player) continue;

    // Check signature champions (best + comfort)
    const signatureIds = [
      ...(player.bestChampions ?? []),
      ...(player.comfortChampions ?? []),
    ];

    let bestFit = 0;
    for (const champId of signatureIds) {
      const champ = champions.find((c) => c.id === champId);
      if (!champ) continue;
      const fit = scoreChampionForPlan(champ, role, plan);
      if (fit > bestFit) bestFit = fit;
    }

    fitSum += bestFit;
    count += 1;
  }

  return count > 0 ? clamp(fitSum / (count * 3), 0, 1) : 0.5;
}

/**
 * Check past series games — what plans worked/failed previously.
 * If user beat us with poke comp in game 1, game 2 wants anti-poke (front-to-back or dive).
 */
function getSeriesAdaptationBonus(plan: DraftPlanType, series: ActiveDraftSeries, ourSide: Side): number {
  if (series.currentGameNumber <= 1) return 0;

  let bonus = 0;
  for (const prevGame of series.games) {
    if (prevGame.number >= series.currentGameNumber) continue;
    if (!prevGame.completed || !prevGame.winnerSide) continue;

    // If we lost this game, want a counter-plan for game 2+
    const weWon = prevGame.winnerSide === ourSide;

    if (!weWon) {
      // We lost — what plan did the enemy have? Pick a counter.
      const enemyPicks = prevGame.winnerSide === "blue" ? prevGame.picksBlue : prevGame.picksRed;
      const enemyPlanGuess = guessPlanFromPicks(enemyPicks);

      // Counter mapping
      const counters: Record<DraftPlanType, DraftPlanType[]> = {
        "dive":          ["front-to-back", "poke"],
        "poke":          ["dive", "pick"],
        "pick":          ["front-to-back", "teamfight"],
        "front-to-back": ["poke", "pick"],
        "teamfight":     ["pick", "poke"],
        "protect-carry": ["dive", "pick"],
        // FRONTLINE_SIDELANE_NEEDS §2.2: forțează 4v5 sau prinde side-laner-ul (COMP_COUNTER_BASE).
        "side-lane":     ["dive", "pick"],
      };

      if (enemyPlanGuess && counters[enemyPlanGuess]?.includes(plan)) {
        bonus += 0.35; // Strong counter bonus
      }
    } else {
      // We won — slight bias towards repeating what worked
      const ourPicks = ourSide === "blue" ? prevGame.picksBlue : prevGame.picksRed;
      const ourPlanGuess = guessPlanFromPicks(ourPicks);
      if (ourPlanGuess === plan) bonus += 0.15;
    }
  }

  return clamp(bonus, -0.3, 0.5);
}

/**
 * Given a finished team comp, guess what plan it was.
 */
function guessPlanFromPicks(picks: string[]): DraftPlanType | null {
  if (picks.length < 3) return null;
  return readCompIdentity(picks).dominant;
}

/**
 * Check user bad matchups — what champions did the user lose with historically?
 * If user has Azir at 30% WR, AI should plan around picking/denying Azir counters.
 * Returns a score boost for plans that can exploit user weaknesses.
 */
function getUserWeaknessBonus(
  plan: DraftPlanType,
  userRoster: Partial<Record<Role, string>>
): number {
  let bonus = 0;

  for (const role of ROLE_ORDER) {
    const userPlayerId = userRoster[role];
    if (!userPlayerId) continue;

    const userPlayer = playersById.get(userPlayerId);
    if (!userPlayer) continue;

    // Find user's worst champions by history
    const worstChamps: Array<{ championId: string; winRate: number }> = [];
    for (const champ of champions) {
      const metrics = getPlayerChampionHistoryMetrics(userPlayerId, champ.id);
      if (metrics.games < 3) continue;
      if (metrics.smoothedWinRate < 0.45) {
        worstChamps.push({ championId: champ.id, winRate: metrics.smoothedWinRate });
      }
    }

    // Check if this plan has good counters to user's bad champions
    for (const weak of worstChamps) {
      const weakChamp = champions.find((c) => c.id === weak.championId);
      if (!weakChamp) continue;
      // If weak champion is counter-able by this plan's tags, bonus
      const weakProfile = getChampionRoleProfile(weakChamp, role);
      const weakTags = new Set(weakProfile?.tags ?? []);
      const planDesired = getIdentityTags(plan).desired;

      // Example: user bad at Zeri (ranged/self-sufficient) → dive plan exploits
      if (weakTags.has("ranged") && planDesired.includes("dive")) bonus += 0.1;
      if (weakTags.has("scaling") && planDesired.includes("burst")) bonus += 0.1;
      if (weakTags.has("poke") && planDesired.includes("engage")) bonus += 0.08;
    }
  }

  return clamp(bonus, 0, 0.5);
}

// ─── Main: choose the plan ──────────────────────────────────────────────────

export function chooseDraftPlan(args: {
  side: Side;
  game: DraftGameState;
  series: ActiveDraftSeries;
  aiRoster: Partial<Record<Role, string>>;
  userRoster: Partial<Record<Role, string>>;
  save: DraftSave | null;
  /** §4.2 — planul calculat la pick-ul anterior; după al 3-lea pick propriu rămâne acesta. */
  lockedPlan?: DraftPlan | null;
  /** §7.4 — identitatea cu cel mai bun winrate a adversarului în sezon. */
  seasonEnemyBestIdentity?: CompIdentity | null;
  /** DRAFT_REALISM §8 — stilurile preferate ale echipei (+preferredPlanBonus). */
  preferredStyles?: string[];
}): DraftPlan | null {
  const aiPicks = args.side === "blue" ? args.game.picksBlue : args.game.picksRed;
  // §4.2: după al 3-lea pick propriu planul e blocat (înainte: null de aici încolo).
  if (aiPicks.length >= PLAN.lockAfterOwnPicks && args.lockedPlan) {
    return { ...args.lockedPlan, lockedAtPick: args.lockedPlan.lockedAtPick ?? PLAN.lockAfterOwnPicks };
  }

  // §4.2: cu ≥ 1 pick propriu, planul se ancorează pe ce am luat (media fit-ului pe pick-uri).
  const lockedRoles = (args.side === "blue" ? args.game.pickRolesBlue : args.game.pickRolesRed) ?? {};
  const ownRoles = aiPicks.length ? resolveRoleAssignments(aiPicks, args.aiRoster, lockedRoles) : {};
  const roleOf = (championId: string) =>
    (ROLE_ORDER.find((role) => ownRoles[role] === championId) ?? null) as Role | null;
  const anchorId = aiPicks[0];
  // DUO §2.4: partenerul ancorei e indisponibil dacă e banat, luat de adversar sau jucat într-un joc anterior.
  const enemyPicksForPartner = args.side === "blue" ? args.game.picksRed : args.game.picksBlue;
  const unavailableForPartner = new Set<string>([...args.game.bansBlue, ...args.game.bansRed, ...enemyPicksForPartner]);
  for (const previous of args.series.games) {
    if (previous.number >= args.game.number) continue;
    for (const id of [...previous.picksBlue, ...previous.picksRed]) unavailableForPartner.add(id);
  }
  const anchorIsPriority = anchorId
    ? isPriorityPick(anchorId, roleOf(anchorId), (partnerId) => aiPicks.includes(partnerId) || !unavailableForPartner.has(partnerId))
    : false;
  const anchorWeight = aiPicks.length ? (anchorIsPriority ? PLAN.priorityAnchorWeight : PLAN.anchorWeight) : 0;
  const enemyPicks = args.side === "blue" ? args.game.picksRed : args.game.picksBlue;
  const enemyIdentity =
    enemyPicks.length >= DRAFT_THINKING_CONFIG.compCounter.minEnemyPicks
      ? readCompIdentity(enemyPicks)
      : { dominant: null, strength: 0 };
  const getAnchorFit = (plan: DraftPlanType) => {
    let total = 0;
    let weight = 0;
    aiPicks.forEach((id, index) => {
      const champion = champions.find((entry) => entry.id === id);
      if (!champion) return;
      // Priority pick-ul (primul) contează de `priorityPickFitWeight` ori: draftul se construiește în jurul lui.
      const pickWeight = index === 0 && anchorIsPriority ? PLAN.priorityPickFitWeight : 1;
      total += getCandidateIdentityFit(champion, roleOf(champion.id), plan) * pickWeight;
      weight += pickWeight;
    });
    const average = weight ? total / weight : 0;
    return clamp((average + 3) / 6, 0, 1);
  };

  // Available champions (not banned, not picked)
  const unavailable = new Set([
    ...args.game.bansBlue,
    ...args.game.bansRed,
    ...args.game.picksBlue,
    ...args.game.picksRed,
  ]);
  const availableChampions = champions.filter((c) => !unavailable.has(c.id));

  // FRONTLINE_SIDELANE_NEEDS §2.2: side-lane apare doar din roster și meta (nicio echipă n-o are în preferredStyles).
  const plans: DraftPlanType[] = ["dive", "poke", "pick", "front-to-back", "teamfight", "protect-carry", "side-lane"];
  const scored: Array<{ plan: DraftPlanType; score: number; breakdown: Record<string, number> }> = [];

  for (const plan of plans) {
    const metaCoverage = getMetaCoverageForPlan(plan, availableChampions);
    const rosterFit = getRosterFitForPlan(plan, args.aiRoster);
    const seriesAdapt = getSeriesAdaptationBonus(plan, args.series, args.side);
    const userWeakness = getUserWeaknessBonus(plan, args.userRoster);

    // Weighted score
    const baseScore =
      metaCoverage * 0.35 +    // Access to OP champions is biggest factor
      rosterFit * 0.30 +       // Team must be able to execute the plan
      seriesAdapt * 0.20 +     // Adaptation between games matters
      userWeakness * 0.15;     // Exploit user weaknesses where possible
    // §4.2: ancora ia `anchorWeight`, restul ponderilor se scalează ca suma să rămână 1.
    const anchorFit = anchorWeight > 0 ? getAnchorFit(plan) : 0;
    // §6.1: cu ≥ 2 pick-uri inamice, cât de bine bate planul identitatea lor (0..1).
    const enemyCompMatchup = enemyIdentity.dominant
      ? clamp((COMP_COUNTER_MATRIX[plan][enemyIdentity.dominant] * enemyIdentity.strength + 1) / 2, 0, 1)
      : 0;
    const enemyWeight = enemyIdentity.dominant ? DRAFT_THINKING_CONFIG.compCounter.planWeight : 0;
    // §7.4: planurile care bat identitatea preferată a adversarului în sezon.
    const seasonEnemyIdentity = getSeasonEnemyIdentityFactor(plan, args.seasonEnemyBestIdentity ?? null);
    const seasonWeight = args.seasonEnemyBestIdentity ? DRAFT_THINKING_CONFIG.season.planWeight : 0;
    const score =
      ((baseScore * (1 - anchorWeight) + anchorFit * anchorWeight) * (1 - enemyWeight) + enemyCompMatchup * enemyWeight) *
        (1 - seasonWeight) +
      seasonEnemyIdentity * seasonWeight +
      (args.preferredStyles?.includes(plan) ? DRAFT_THINKING_CONFIG.style.preferredPlanBonus : 0);

    scored.push({
      plan,
      score,
      breakdown: { metaCoverage, rosterFit, seriesAdapt, userWeakness, anchorFit, enemyCompMatchup, seasonEnemyIdentity },
    });
  }

  scored.sort((a, b) => b.score - a.score);

  // 0 pick-uri proprii: top 2 cu randomness (70/30), ca AI-ul să nu fie 100% determinist.
  // §4.2: după primul pick propriu, fără randomness — planul urmează ancora.
  const seed = `${args.series.seriesId}:${args.series.currentGameNumber}:${args.side}:plan-select`;
  const roll = hashString(seed) % 100;
  const chosen = aiPicks.length ? scored[0] : roll < 70 ? scored[0] : scored[1] ?? scored[0];

  if (!chosen || chosen.score < 0.25) return null; // No good plan

  const reasoning: string[] = [];
  if (chosen.breakdown.metaCoverage >= 0.6) reasoning.push("meta has strong OP pool");
  if (chosen.breakdown.rosterFit >= 0.6) reasoning.push("team signatures fit");
  if (chosen.breakdown.seriesAdapt >= 0.25) reasoning.push("counter-adaptation from previous game");
  if (chosen.breakdown.userWeakness >= 0.2) reasoning.push("exploits user champion weaknesses");

  if (anchorId && chosen.breakdown.anchorFit >= 0.6) reasoning.push(`built around ${anchorId}`);

  return {
    type: chosen.plan,
    confidence: clamp(chosen.score, 0, 1),
    reasoning,
    ...(anchorId ? { anchorChampionId: anchorId, anchorIsPriority } : {}),
    ...(aiPicks.length >= PLAN.lockAfterOwnPicks ? { lockedAtPick: PLAN.lockAfterOwnPicks } : {}),
  };
}

// ─── Score alignment with current plan ──────────────────────────────────────

/**
 * Called from scorePickCandidate — returns bonus/penalty based on how well
 * the candidate fits the chosen plan. Only active during the first 4 picks
 * (the plan "locks in" after comp is mostly formed).
 */
export function getPlanAlignmentBonus(
  candidate: Champion,
  role: Role | null,
  plan: DraftPlan | null,
  pickNumber: number
): number {
  if (!plan) return 0;

  const fit = scoreChampionForPlan(candidate, role, plan.type);

  // DRAFT_REALISM §5: angajamentul pe pick (fostul commitmentByPick) e acum ponderea `comp` pe fază;
  // planul rămâne activ până la ultimul pick (`pickNumber` nu mai scalează).
  void pickNumber;
  const alignment = fit * 0.7 * plan.confidence;

  return clamp(alignment, PLAN.alignmentClamp[0], PLAN.alignmentClamp[1]);
}
