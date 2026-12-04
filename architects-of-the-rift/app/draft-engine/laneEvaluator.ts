import type { Role } from "@/app/types/champion";
import { ROLE_ORDER } from "./draftTypes";
import type { LanePhaseResult, LaneRoleBreakdown } from "./matchSimulationTypes";
import {
  average,
  championBlindSafety,
  clamp,
  getChampionByIdSafe,
  getPlayerByIdSafe,
  playerChampionDraftFit,
  playerSkill,
  playerChampionMatchupHistoryEdge,
  round1,
} from "./matchSimulationUtils";
import { getHistoryAdjustedLaneBonus } from "./playerHistoryEvaluator";
import { getLaneMatchupEdge } from "./matchupScoring";
import { getChampionStatsForRole } from "./championRoleStatsSystem";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";
import type { LaneOrder } from "./laneOrder";
import { getActiveTrait } from "@/app/utils/playerTraitUtils";
import { getJunglerFocusFactor, getResourceDemand } from "./championResource";
import { getOffers } from "./championRoleAttributes";
import { getRoamingSupport } from "./traitEffects";

function earlyStatScore(championId: string | null, role: Role) {
  const champion = getChampionByIdSafe(championId);
  if (!champion) return 5;

  const stats = getChampionStatsForRole(champion, role);
  const cs = clamp(((stats.csDiffAt15 ?? 0) + 15) / 30, 0, 1) * 10;
  const gold = clamp(((stats.goldDiffAt15 ?? 0) + 700) / 1400, 0, 1) * 10;
  const xp = clamp(((stats.xpDiffAt15 ?? 0) + 500) / 1000, 0, 1) * 10;

  return clamp(cs * 0.3 + gold * 0.45 + xp * 0.25, 0, 10);
}

function jungleInfluence(role: Role, playerId: string | null, championId: string | null) {
  if (role !== "jungle") return 0;
  const player = getPlayerByIdSafe(playerId);
  const champion = getChampionByIdSafe(championId);
  if (!player || !champion) return 5;

  const roam = getOffers(champion, "jungle")
    .filter((offer) => ["roamPressure", "engage", "earlyPrio", "reliableCC"].includes(offer.type))
    .reduce((sum, offer) => sum + offer.strength, 0);

  const macro = playerSkill("macro", playerId);
  const execution = playerSkill("execution", playerId);

  return clamp(roam * 0.68 + macro * 0.82 + execution * 0.35, 0, 10);
}

type LaneContext = {
  blueRoster: Partial<Record<Role, string>>;
  redRoster: Partial<Record<Role, string>>;
  assignmentsBlue: Partial<Record<Role, string>>;
  assignmentsRed: Partial<Record<Role, string>>;
  /** PLAYER_TRAITS §7.3 — cine a ales primul pe fiecare lane (lipsă = fără efectele de blind / counter). */
  laneOrder?: { blue: LaneOrder; red: LaneOrder };
  /** PLAYER_TRAITS §7.4 — roluri pe care un series_adapter a pierdut lane-ul contra aceluiași jucător în jocul anterior. */
  adapted?: { blue: Partial<Record<Role, boolean>>; red: Partial<Record<Role, boolean>> };
};

/**
 * PLAYER_TRAITS §7.4 — trait-urile de lane ale jucătorului ajustează termenul de matchup:
 *   pozitiv: × (1 + counterLaneBoost × int) pentru counter_specialist pe counter, + dominatorBoost × int pentru
 *     lane_dominator; multiplicatorul total ≤ matchupBoostCap;
 *   negativ: × (1 − cea mai mare reducere) dintre blind_safe pe blind (blindSafeShield) și matchup_resilient
 *     (resilientShield), fără cumul;
 *   counter_specialist pe blind: − counterBlindPenalty la scorul de lane.
 * Fără trait-uri active, factorul e 1 și penalizarea 0 (comportament identic).
 */
function laneTraitEffect(
  playerId: string | null,
  matchup: number,
  order: "blind" | "counter" | undefined,
  adapted = false,
  championId: string | null = null,
  role: Role | null = null,
) {
  const T = DRAFT_THINKING_CONFIG.traits;
  const player = getPlayerByIdSafe(playerId);
  const result = { factor: 1, penalty: 0, notes: [] as string[] };
  if (!player) return result;
  const counter = getActiveTrait(player, "counter_specialist");
  const blindSafe = getActiveTrait(player, "blind_safe");
  const resilient = getActiveTrait(player, "matchup_resilient");
  const dominator = getActiveTrait(player, "lane_dominator");
  const adapter = adapted ? getActiveTrait(player, "series_adapter") : null;
  if (matchup > 0) {
    let boost = 0;
    if (counter && order === "counter") {
      boost += T.counterLaneBoost * counter.intensity;
      result.notes.push("counter-pick edge");
    }
    if (dominator) {
      boost += T.dominatorBoost * dominator.intensity;
      result.notes.push("lane dominance");
    }
    result.factor = Math.min(T.matchupBoostCap, 1 + boost);
  } else if (matchup < 0) {
    const blindShield = blindSafe && order === "blind" ? T.blindSafeShield * blindSafe.intensity : 0;
    const resilientShield = resilient ? T.resilientShield * resilient.intensity : 0;
    const adapterShield = adapter ? T.seriesAdapterLaneShield * adapter.intensity : 0;
    // §5.3a: doar weakside_ready (nu enabler), pe un campion cu cerere ≤ weaksideMax, pe top / adc. Nu se cumulează.
    const weakside = role === "top" || role === "adc" ? getActiveTrait(player, "weakside_ready") : null;
    const weaksideShield =
      weakside && championId && getResourceDemand(championId, role!) <= DRAFT_THINKING_CONFIG.attributes.weaksideMax
        ? weakside.intensity === 2 ? T.weaksideLaneShieldStrong : T.weaksideLaneShield
        : 0;
    const shield = Math.max(blindShield, resilientShield, adapterShield, weaksideShield);
    if (shield > 0) {
      result.factor = 1 - shield;
      result.notes.push(
        // „weakside lane held” (nu „weakside held”, care e nota junglerului pe o parte a hărții).
        shield === weaksideShield ? "weakside lane held" : shield === resilientShield ? "lane held" : shield === adapterShield ? "adapted" : "blind held",
      );
    }
  }
  if (counter && order === "blind") {
    result.penalty = T.counterBlindPenalty;
    result.notes.push("forced to blind");
  }
  return result;
}

/**
 * PLAYER_TRAITS §8.3 — junglerul pe o parte a hărții: topside_jungler → + jungleSideBoost × intensity pe top și mid,
 * − jungleSideAwayPenalty pe adc și support; botside_jungler invers. Lanerul ajutat cu resource_hog primește încă
 * + jungleSideHogBonus; un weakside_ready de pe partea opusă nu primește malusul (e obișnuit fără jungler).
 */
function jungleSideEffect(role: Role, roster: Partial<Record<Role, string>>, assignments: Partial<Record<Role, string>>): { delta: number; note: string | null } {
  if (role === "jungle") return { delta: 0, note: null };
  const jungler = getPlayerByIdSafe(roster.jungle ?? null);
  const side = getActiveTrait(jungler, "topside_jungler") ?? getActiveTrait(jungler, "botside_jungler");
  if (!jungler || !side) return { delta: 0, note: null };
  const T = DRAFT_THINKING_CONFIG.traits;
  const laner = getPlayerByIdSafe(roster[role] ?? null);
  const topside = role === "top" || role === "mid";
  const helped = side.id === "topside_jungler" ? topside : !topside;
  if (helped) {
    const hog = getActiveTrait(laner, "resource_hog") ? T.jungleSideHogBonus : 0;
    // PLAYTEST_1_FIXES §3.1: un jungler de farm ajută mai puțin un laner care vrea resurse (× 0,6), un enabler mai mult.
    const focus = getJunglerFocusFactor(assignments, role);
    const delta = (T.jungleSideBoost * side.intensity + hog) * focus;
    if (focus < 1) {
      const junglerChampion = getChampionByIdSafe(assignments.jungle ?? null)?.name ?? "The jungler";
      return { delta, note: `${junglerChampion} farms: ${laner?.name ?? "the laner"} gets less jungle help` };
    }
    return { delta, note: hog ? "jungle plays for the carry" : "jungle help" };
  }
  if (getActiveTrait(laner, "weakside_ready")) return { delta: 0, note: "weakside held" };
  return { delta: -T.jungleSideAwayPenalty, note: "jungle away" };
}

/**
 * PLAYTEST_1_FIXES §4.4 — supportul care roamează (roaming_support pe un campion cu roamPressure ≥ roamSupportMin):
 * mid și jungle + roamSkirmishBoost × intensity (ajutor la skirmish-uri în early); ADC și support − roamBotCost ×
 * intensity, anulat de un ADC weakside_ready sau cu cerere ≤ weaksideMax (se descurcă singur). Cu un ADC de lane 2v2
 * (cerere ≥ roamAdcAloneMin) supportul nu roamează deloc: fără efect, nota „<support> stays with <ADC>” pe bot.
 */
function roamSupportEffect(role: Role, roster: Partial<Record<Role, string>>, assignments: Partial<Record<Role, string>>): { delta: number; note: string | null } {
  if (role === "top") return { delta: 0, note: null };
  const roam = getRoamingSupport(roster, assignments.support);
  if (!roam) return { delta: 0, note: null };
  const T = DRAFT_THINKING_CONFIG.traits;
  const adcId = assignments.adc ?? null;
  if (adcId && getResourceDemand(adcId, "adc") >= T.roamAdcAloneMin) {
    const adcName = getChampionByIdSafe(adcId)?.name ?? adcId;
    return { delta: 0, note: role === "adc" || role === "support" ? `${roam.player.name} stays with ${adcName}` : null };
  }
  if (role === "mid" || role === "jungle") return { delta: T.roamSkirmishBoost * roam.intensity, note: "support roams" };
  const adcPlayer = getPlayerByIdSafe(roster.adc ?? null);
  if (getActiveTrait(adcPlayer, "weakside_ready") || (adcId && getResourceDemand(adcId, "adc") <= DRAFT_THINKING_CONFIG.attributes.weaksideMax)) {
    return { delta: 0, note: "bot holds alone" };
  }
  return { delta: -T.roamBotCost * roam.intensity, note: "bot left alone" };
}

/** Efectele de hartă pe lane (junglerul pe o parte, supportul care roamează), adunate. */
function mapSideEffect(role: Role, roster: Partial<Record<Role, string>>, assignments: Partial<Record<Role, string>>): { delta: number; note: string | null } {
  const jungle = jungleSideEffect(role, roster, assignments);
  const roam = roamSupportEffect(role, roster, assignments);
  const notes = [jungle.note, roam.note].filter(Boolean);
  return { delta: jungle.delta + roam.delta, note: notes.length ? notes.join(", ") : null };
}

/**
 * NEXT_STEPS B6 — termenul de trait din lane × traits.phaseEffectScale: abaterea factorului de matchup față de 1,
 * penalizarea și efectul junglerului pe o parte a hărții. 3a+: factorul scalat rămâne în [laneShieldFloor,
 * matchupBoostCap] (un scut reduce un matchup pierdut cu cel mult 60%; o amplificare îl crește cu cel mult 50%).
 */
function scaleTraitEffect(trait: { factor: number; penalty: number }, side: { delta: number }) {
  const T = DRAFT_THINKING_CONFIG.traits;
  const scaled = 1 + (trait.factor - 1) * T.phaseEffectScale;
  const factor = Math.min(T.matchupBoostCap, Math.max(T.laneShieldFloor, scaled));
  return { factor, penalty: trait.penalty * T.phaseEffectScale, side: side.delta * T.phaseEffectScale };
}

function buildRoleBreakdown(
  role: Role,
  bluePlayerId: string | null,
  redPlayerId: string | null,
  blueChampionId: string | null,
  redChampionId: string | null,
  lane: LaneContext
): LaneRoleBreakdown {
  // DRAFT_SIM_ALIGNMENT §3.1: aceeași funcție ca în evaluatorul de draft (counterScore).
  const blueMatchup = getLaneMatchupEdge(role, lane.assignmentsBlue, lane.assignmentsRed, lane.blueRoster, lane.redRoster);
  const redMatchup = getLaneMatchupEdge(role, lane.assignmentsRed, lane.assignmentsBlue, lane.redRoster, lane.blueRoster);
  const blueTrait = laneTraitEffect(bluePlayerId, blueMatchup, lane.laneOrder?.blue[role], lane.adapted?.blue[role], blueChampionId, role);
  const redTrait = laneTraitEffect(redPlayerId, redMatchup, lane.laneOrder?.red[role], lane.adapted?.red[role], redChampionId, role);
  const blueSide = mapSideEffect(role, lane.blueRoster, lane.assignmentsBlue);
  const redSide = mapSideEffect(role, lane.redRoster, lane.assignmentsRed);
  const blueScaled = scaleTraitEffect(blueTrait, blueSide);
  const redScaled = scaleTraitEffect(redTrait, redSide);

  const blueDraftFit = playerChampionDraftFit(bluePlayerId, blueChampionId);
  const redDraftFit = playerChampionDraftFit(redPlayerId, redChampionId);

  // Scorurile de jucător relativ la ligă (10 = jucătorul median, vezi skillAtLegacyBaseline).
  const blueExec = playerSkill("execution", bluePlayerId);
  const redExec = playerSkill("execution", redPlayerId);
  const blueLaning = playerSkill("laning", bluePlayerId);
  const redLaning = playerSkill("laning", redPlayerId);
  const blueConsistency = playerSkill("consistency", bluePlayerId);
  const redConsistency = playerSkill("consistency", redPlayerId);

  const blueEarly = earlyStatScore(blueChampionId, role);
  const redEarly = earlyStatScore(redChampionId, role);

  const blueBlind = championBlindSafety(getChampionByIdSafe(blueChampionId), role);
  const redBlind = championBlindSafety(getChampionByIdSafe(redChampionId), role);

  const blueHistoryMatchup = playerChampionMatchupHistoryEdge(
    bluePlayerId,
    blueChampionId,
    redChampionId
  );
  const redHistoryMatchup = playerChampionMatchupHistoryEdge(
    redPlayerId,
    redChampionId,
    blueChampionId
  );
  const blueHistoryLaneBonus = getHistoryAdjustedLaneBonus(
    bluePlayerId,
    blueChampionId,
    redChampionId
  );
  const redHistoryLaneBonus = getHistoryAdjustedLaneBonus(
    redPlayerId,
    redChampionId,
    blueChampionId
  );

  const blueBase = clamp(
    blueEarly * 0.26 +
      blueDraftFit * 0.2 +
      blueExec * 0.1 +
      blueLaning * 0.16 +
      blueConsistency * 0.08 +
      blueBlind * 0.06 +
      jungleInfluence(role, bluePlayerId, blueChampionId) * 0.14 +
      blueMatchup * 0.42 * DRAFT_THINKING_CONFIG.simulation.laneMatchupScale * blueScaled.factor +
      blueHistoryMatchup * 0.3 +
      blueHistoryLaneBonus * 0.7 -
      blueScaled.penalty +
      blueScaled.side,
    0,
    10
  );

  const redBase = clamp(
    redEarly * 0.26 +
      redDraftFit * 0.2 +
      redExec * 0.1 +
      redLaning * 0.16 +
      redConsistency * 0.08 +
      redBlind * 0.06 +
      jungleInfluence(role, redPlayerId, redChampionId) * 0.14 +
      redMatchup * 0.42 * DRAFT_THINKING_CONFIG.simulation.laneMatchupScale * redScaled.factor +
      redHistoryMatchup * 0.3 +
      redHistoryLaneBonus * 0.7 -
      redScaled.penalty +
      redScaled.side,
    0,
    10
  );

  const volatility = round1(
    clamp(
      average([
        Math.abs(blueMatchup),
        Math.abs(redMatchup),
        Math.abs(blueExec - redExec),
        Math.abs(blueEarly - redEarly),
      ]) * 0.75,
      1,
      10
    )
  );

  const noteParts: string[] = [];
  if (blueMatchup - redMatchup >= 2) noteParts.push("blue matchup edge");
  if (redMatchup - blueMatchup >= 2) noteParts.push("red matchup edge");
  if (blueHistoryLaneBonus - redHistoryLaneBonus >= 0.45) noteParts.push("blue player comfort edge");
  if (redHistoryLaneBonus - blueHistoryLaneBonus >= 0.45) noteParts.push("red player comfort edge");
  if (Math.abs(blueEarly - redEarly) >= 1.5) noteParts.push("early priority split");
  if (role === "jungle" && Math.abs(blueExec - redExec) >= 1.5) noteParts.push("pathing influence");
  // PLAYER_TRAITS §7.4: „blue counter-pick edge”, „red blind held”, „blue lane dominance” …
  for (const note of blueTrait.notes) noteParts.push(`blue ${note}`);
  for (const note of redTrait.notes) noteParts.push(`red ${note}`);
  // PLAYER_TRAITS §8.3: „blue jungle help”, „red jungle away”, „blue jungle plays for the carry”.
  if (blueSide.note) noteParts.push(`blue ${blueSide.note}`);
  if (redSide.note) noteParts.push(`red ${redSide.note}`);

  return {
    role,
    blueChampionId,
    redChampionId,
    bluePlayerId,
    redPlayerId,
    blueScore: round1(blueBase),
    redScore: round1(redBase),
    volatility,
    note: noteParts.join(", ") || "stable lane",
  };
}

export function evaluateLanePhase(args: {
  blueRoster: Partial<Record<Role, string>>;
  redRoster: Partial<Record<Role, string>>;
  assignmentsBlue: Partial<Record<Role, string>>;
  assignmentsRed: Partial<Record<Role, string>>;
  laneOrder?: { blue: LaneOrder; red: LaneOrder };
  adapted?: { blue: Partial<Record<Role, boolean>>; red: Partial<Record<Role, boolean>> };
}): LanePhaseResult {
  const roles = ROLE_ORDER.map((role) =>
    buildRoleBreakdown(
      role,
      args.blueRoster[role] ?? null,
      args.redRoster[role] ?? null,
      args.assignmentsBlue[role] ?? null,
      args.assignmentsRed[role] ?? null,
      args
    )
  );

  const blueScore = round1(average(roles.map((role) => role.blueScore)));
  const redScore = round1(average(roles.map((role) => role.redScore)));
  const volatility = round1(average(roles.map((role) => role.volatility)));

  return {
    blueScore,
    redScore,
    volatility,
    roles,
  };
}
