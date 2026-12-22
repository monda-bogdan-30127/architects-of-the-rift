import { champions } from "@/app/data/champions";
import { players } from "@/app/data/players";
import { getTeamBySlug, getTeams } from "@/app/data/teamRegistry";
import type { Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import type {
  ActiveDraftSeries,
  DraftGameState,
  DraftSave,
  DraftSimulationResult,
  Side,
} from "./draftTypes";
import {
  evaluatePlayerPower,
  evaluateTeamDraft,
  getChampionById,
  getPlayerById,
} from "./draftEvaluator";
import { assignmentsCoverPicks, resolveRoleAssignments } from "./draftRoleResolver";
import { ROLE_ORDER } from "./draftTypes";
import type { MatchFlowLabel, MatchProfile, OutcomeFactor, OutcomeFactorKey, PhaseBreakdown, PlayerGameScore, TeamPhaseScores } from "./matchSimulationTypes";
import { computeTendencyEvents } from "./tendencyEventSystem";
import { computeTeamChemistry, getPlayerPersonalityModifiers } from "./personalitySystem";
import { evaluateTeamfight } from "./teamfightSystem";
import { getHighDemandPicks, getResourceConflictExcess } from "./championResource";
import { getLaneOrder } from "./laneOrder";
import { getSeriesRatingEffect, getSetupRatingEffect, lostLaneLastGameVs, setupDependenceFactor, teamSetupFor } from "./traitEffects";
import { getActiveTrait } from "@/app/utils/playerTraitUtils";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";
import { getChampionRoleProfile } from "./championProfileSystem";
import { evaluateLanePhase } from "./laneEvaluator";
import { DAMAGE_PHASES, getDamagePhaseTerms } from "./teamDamage";
import { getMatchupValueVsTeam } from "./matchupScoring";
import { MUSTWITH_CONFIG, getCompletedMustWithPairs } from "./mustWithPriority";

/** 4.8: ponderea avantajului de matchup pe fazele mid/late (early e acoperit de lane phase). */
const MATCHUP_PHASE_EDGE_FACTOR = 0.35;

type PhaseEdge = { early: number; mid: number; late: number };

function computeTeamMatchupPhaseEdge(
  assignments: Partial<Record<Role, string>>,
  enemyAssignments: Partial<Record<Role, string>>,
  roster: Partial<Record<Role, string>>,
  enemyRoster: Partial<Record<Role, string>>
): PhaseEdge {
  const allyIds = Object.values(assignments).filter(Boolean) as string[];
  const enemyIds = Object.values(enemyAssignments).filter(Boolean) as string[];
  const edge: PhaseEdge = { early: 0, mid: 0, late: 0 };
  for (const phase of ["early", "mid", "late"] as const) {
    for (const [role, allyId] of Object.entries(assignments) as [Role, string | undefined][]) {
      if (!allyId) continue;
      edge[phase] += getMatchupValueVsTeam(allyId, role, enemyIds, {
        phase,
        ownAllyIds: allyIds,
        ownPlayerId: roster[role] ?? null,
        enemyRoster,
        enemyAssignments,
      }).total;
    }
  }
  return edge;
}

/** Suma pe roluri a valorilor de matchup în fiecare fază, pentru ambele echipe. */
function computeMatchupPhaseEdge(
  assignmentsBlue: Partial<Record<Role, string>>,
  assignmentsRed: Partial<Record<Role, string>>,
  blueRoster: Partial<Record<Role, string>> = {},
  redRoster: Partial<Record<Role, string>> = {}
): { blue: PhaseEdge; red: PhaseEdge } {
  return {
    blue: computeTeamMatchupPhaseEdge(assignmentsBlue, assignmentsRed, blueRoster, redRoster),
    red: computeTeamMatchupPhaseEdge(assignmentsRed, assignmentsBlue, redRoster, blueRoster),
  };
}
import {
  average,
  championExecutionDifficulty,
  championMetaPower,
  clamp,
  getChampionByIdSafe,
  getTeamPhaseStrength,
  getPlayerPhaseStrengthBaseline,
  getTeamChampionPhasePower,
  getPhaseIdentityAlignment,
  lateGameScore,
  objectiveControlScore,
  getMidPokeTerm,
  getSideLanePhaseTerm,
  playerChampionArchetypeFit,
  playerChampionDraftFit,
  playerSkill,
  skillAtLegacyBaseline,
  playerTeamfightScore,
  round1,
  seededNoise,
  teamAssignmentQuality,
} from "./matchSimulationUtils";
import { updatePlayerHistoryFromResolvedGame } from "./playerHistoryStorage";
import { recordTeamSeasonGames } from "./teamSeasonStorage";
import { recordGameLogRows, type Competition, type GameStage } from "./gameLogStorage";
import { inferSeriesCompetition, inferSeriesStage } from "./seriesMeta";
import { getCurrentSplitInfo } from "@/app/utils/splitHistoryStorage";
import {
  computeLaneSnowball,
  getChampionPowerSpikeMultiplier,
  rollMacroMistake,
  getChampionMasteryBonus,
} from "./simulationEventsSystem";
import {
  simulateJunglePathing,
  computeDraftSpikeWindows,
  checkComebackReversal,
} from "./advancedDraftReading";
import { computeStatlineScore, formatGameLength, generatePlayerKDAs, generateGameLengthMinutes, KDA_CONFIG } from "./kdaGenerator";
import { trackSeriesGame } from "./mvpStorage";
import {
  applyMasteryToFit,
  getMasteryVarianceFactor,
} from "./championMasteryDraftSystem";
import { clearSignatureSlotCache } from "./championMasteryDraftSystem";
import { clearAdvancedContextCache } from "./championMasteryAdvanced";
import {
  getSpiritScoreModifier,
  getSpiritVarianceFactor,
} from "./playerSpiritStorage";
import {
  appendGameToSpiritAccumulator,
  flushSeriesToSpiritEngine,
} from "./playerSpiritAccumulator";
import { getOffers } from "./championRoleAttributes";

// At the start of each simulation/draft:
clearSignatureSlotCache();
clearAdvancedContextCache();

const playersById = new Map(players.map((player) => [player.id, player]));
const championMap = new Map(champions.map((champion) => [champion.id, champion]));

/** Echipa curentă a unui jucător (roster-ul din salvare, apoi echipa originală); null = necunoscută. */
function resolvePlayerTeamSlug(playerId: string, save: DraftSave | null): string | null {
  for (const [teamSlug, roster] of Object.entries(save?.updatedTeamRosters ?? {})) {
    if (roster && Object.values(roster).includes(playerId)) return teamSlug;
  }
  if (save?.controlledTeamSlug && save.roster && Object.values(save.roster).includes(playerId)) return save.controlledTeamSlug;
  const teamId = playersById.get(playerId)?.teamId;
  return getTeams().find((team) => team.id === teamId)?.slug ?? null;
}

type MatchSimulationInput = {
  game: DraftGameState;
  series: ActiveDraftSeries;
  save: DraftSave | null;
};

function getTeamRoster(teamSlug: string, save: DraftSave | null): Partial<Record<Role, string>> {
  const team = getTeamBySlug(teamSlug) ?? null;

  const typedTeam = team as
    | {
      slug?: string;
      roster?: Partial<Record<Role, string>>;
    }
    | null;

  const baseRoster =
    typedTeam?.roster && typeof typedTeam.roster === "object" ? typedTeam.roster : {};

  if (!save) return baseRoster;
  if (save.updatedTeamRosters?.[teamSlug]) return save.updatedTeamRosters[teamSlug];
  if (save.controlledTeamSlug === teamSlug && save.roster) return save.roster;
  return baseRoster;
}

function getGameTeamSlugsForGameNumber(series: ActiveDraftSeries, gameNumber: number) {
  const blueTeamSlug = series.games[0]?.number === 1 ? series.blueTeamSlug : series.blueTeamSlug;
  const redTeamSlug = series.games[0]?.number === 1 ? series.redTeamSlug : series.redTeamSlug;

  const swapCountFromCurrent = Math.max(0, series.currentGameNumber - gameNumber);
  if (swapCountFromCurrent % 2 === 1) {
    return {
      blueTeamSlug: series.redTeamSlug,
      redTeamSlug: series.blueTeamSlug,
    };
  }

  return {
    blueTeamSlug,
    redTeamSlug,
  };
}

function computeSeriesScoreAfterGame(input: MatchSimulationInput, winnerSide: "blue" | "red") {
  let blueWins = 0;
  let redWins = 0;

  for (const game of input.series.games) {
    if (game.number === input.game.number) continue;
    if (!game.completed || !game.winnerSide) continue;

    const gameTeams = getGameTeamSlugsForGameNumber(input.series, game.number);
    const winnerTeamSlug =
      game.winnerSide === "blue" ? gameTeams.blueTeamSlug : gameTeams.redTeamSlug;

    if (winnerTeamSlug === input.series.blueTeamSlug) blueWins += 1;
    if (winnerTeamSlug === input.series.redTeamSlug) redWins += 1;
  }

  const currentWinnerTeamSlug =
    winnerSide === "blue" ? input.series.blueTeamSlug : input.series.redTeamSlug;

  if (currentWinnerTeamSlug === input.series.blueTeamSlug) blueWins += 1;
  if (currentWinnerTeamSlug === input.series.redTeamSlug) redWins += 1;

  return { blueWins, redWins };
}

// ─── FIX MOMENTUM: bonus psihologic bazat pe victoriile anterioare din serie ─
// O echipa care conduce 2-0 are un mic avantaj de moral/incredere.
// O echipa care pierde 0-2 are o mica penalitate (presiune).
// Efectul e intentionat mic (max ±0.45) ca sa nu domine, dar sa existe.
function computeSeriesMomentum(
  series: ActiveDraftSeries,
  side: "blue" | "red",
  currentGameNumber: number
): number {
  let wins = 0;
  let losses = 0;

  for (const game of series.games) {
    if (game.number >= currentGameNumber) continue;
    if (!game.completed || !game.winnerSide) continue;

    const gameTeams = getGameTeamSlugsForGameNumber(series, game.number);
    const winnerTeamSlug =
      game.winnerSide === "blue" ? gameTeams.blueTeamSlug : gameTeams.redTeamSlug;
    const sideTeamSlug =
      side === "blue" ? series.blueTeamSlug : series.redTeamSlug;

    if (winnerTeamSlug === sideTeamSlug) wins += 1;
    else losses += 1;
  }

  // Net wins * 0.15 per joc: 2-0 → +0.30, 0-2 → -0.30, 1-1 → 0
  return clamp((wins - losses) * 0.15, -0.45, 0.45);
}

function computeExecutionTeamScore(
  roster: Partial<Record<Role, string>>,
  assignments: Partial<Record<Role, string>>
) {
  const values = ROLE_ORDER.map((role) => {
    const playerId = roster[role] ?? null;
    const championId = assignments[role] ?? null;
    const playerExec = playerSkill("execution", playerId);
    const archetypeFit = playerChampionArchetypeFit(playerId, championId);
    const champDifficulty = championExecutionDifficulty(getChampionByIdSafe(championId));
    return clamp(playerExec * 0.58 + archetypeFit * 0.16 + (10 - champDifficulty) * 0.26, 0, 10);
  });

  return round1(average(values));
}

/** Rolurile pe care un series_adapter propriu a pierdut lane-ul contra aceluiași adversar în jocul anterior. */
function adaptedRoles(
  series: MatchSimulationInput["series"],
  game: MatchSimulationInput["game"],
  roster: Partial<Record<Role, string>>,
  enemyRoster: Partial<Record<Role, string>>,
): Partial<Record<Role, boolean>> {
  const result: Partial<Record<Role, boolean>> = {};
  for (const role of ROLE_ORDER) {
    const playerId = roster[role];
    if (!playerId || !getActiveTrait(getPlayerById(playerId), "series_adapter")) continue;
    if (lostLaneLastGameVs(series, game, playerId, enemyRoster[role] ?? null)) result[role] = true;
  }
  return result;
}

/**
 * Conflictul de resurse: pe fiecare carry (cerere ≥ highDemandMin) peste maxHighDemand, execution − penalizare.
 * PLAYER_TRAITS §5.3b — penalizarea pe carry în plus depinde de cine joacă carry-urile: + hogConflictExtra pentru fiecare
 * resource_hog peste primul, − weaksideConflictRelief pentru fiecare weakside_ready / enabler, minim conflictMinPerCarry.
 * Ajustarea de trait × phaseEffectScale / 5: execution e un scor de echipă, iar scala din B6 e calibrată pe efecte
 * mediate pe 5 jucători (aceeași diluare). Fără conflict, neschimbat. Cu cererile neutre (3), niciun carry → neschimbat.
 */
/** Valoarea simResourceConflict la care sunt date constantele de trait ale conflictului (hogConflictExtra etc.). */
const SIM_RESOURCE_CONFLICT_REFERENCE = 0.3;

// used by scripts/draft-scenarios.ts
export function applyResourceConflict(execution: number, assignments: Partial<Record<Role, string>>, roster: Partial<Record<Role, string>>) {
  const excess = getResourceConflictExcess(assignments);
  if (excess <= 0) return execution;
  const T = DRAFT_THINKING_CONFIG.traits;
  const carryPlayers = getHighDemandPicks(assignments).map((pick) => getPlayerById(roster[pick.role] ?? ""));
  const hogs = carryPlayers.filter((player) => getActiveTrait(player, "resource_hog")).length;
  const lowResource = carryPlayers.filter((player) => getActiveTrait(player, "weakside_ready") || getActiveTrait(player, "enabler")).length;
  // 3b: constantele de trait sunt date la simResourceConflict = 0.3; cresc proporțional cu el.
  const base = DRAFT_THINKING_CONFIG.attributes.simResourceConflict;
  const relative = base / SIM_RESOURCE_CONFLICT_REFERENCE;
  const traitAdjust = (T.hogConflictExtra * Math.max(0, hogs - 1) - T.weaksideConflictRelief * lowResource) * (T.phaseEffectScale / ROLE_ORDER.length) * relative;
  const perCarry = Math.max(T.conflictMinPerCarry * relative, base + traitAdjust);
  return round1(clamp(execution - perCarry * excess, 0, 10));
}

/** §5.3b — „Azir, Jayce, Kalista” când echipa are conflict de resurse (pentru „Why it ended”). */
function resourceConflictDetail(assignments: Partial<Record<Role, string>>): string | undefined {
  if (getResourceConflictExcess(assignments) <= 0) return undefined;
  return getHighDemandPicks(assignments).map((pick) => getChampionById(pick.championId)?.name ?? pick.championId).join(", ");
}

function computeClutchTeamScore(roster: Partial<Record<Role, string>>) {
  return round1(
    average(
      ROLE_ORDER.map((role) => {
        const playerId = roster[role] ?? null;
        return clamp(
          playerSkill("clutch", playerId) * 0.62 +
          playerSkill("consistency", playerId) * 0.2 +
          playerSkill("teamfight", playerId) * 0.18,
          0,
          10
        );
      })
    )
  );
}

function computeMetaAverage(assignments: Partial<Record<Role, string>>) {
  return round1(average(ROLE_ORDER.map((role) => championMetaPower(assignments[role] ?? null, role))));
}

/** Star power relativ la ligă (vezi skillAtLegacyBaseline); fără jucător, 10. */
function computeStarPower(playerId: string | null) {
  const player = playerId ? getPlayerById(playerId) : null;
  if (!player) return 10;
  return skillAtLegacyBaseline("star", computeStarPowerRaw(player), computeStarPowerRaw);
}

/** Star power pe 0–10 (stats-urile vechi normalizate). */
function computeStarPowerRaw(player: Player) {

  const stats = player.stats;
  const advanced = player.advancedProfile?.primary;
  const advancedStar = advanced
    ? (advanced.mechanics * 0.14 +
      advanced.teamfighting * 0.16 +
      advanced.mapAwareness * 0.12 +
      advanced.clutchFactor * 0.2 +
      advanced.currentForm * 0.18 +
      advanced.metaReadiness * 0.2) /
    10
    : 5;

  const legacyStar =
    stats.mec * 0.2 +
    stats.mac * 0.15 +
    stats.tfg * 0.15 +
    stats.con * 0.15 +
    stats.iq * 0.15 +
    stats.clt * 0.2;

  return clamp((legacyStar / 10) * 0.38 + advancedStar * 0.62, 0, 10);
}

function determineMatchProfile(args: {
  blueAssignments: Partial<Record<Role, string>>;
  redAssignments: Partial<Record<Role, string>>;
  blueDraft: ReturnType<typeof evaluateTeamDraft>;
  redDraft: ReturnType<typeof evaluateTeamDraft>;
  laneVolatility: number;
}): MatchProfile {

  // FRONTLINE_SIDELANE_NEEDS §3.2: offers pe rolul asignat.
  const offersOf = (assignments: Partial<Record<Role, string>>) =>
    ROLE_ORDER.flatMap((role) => {
      const champion = getChampionById(assignments[role] ?? "");
      return champion ? getOffers(champion, role) : [];
    });
  const blueLanePrio = offersOf(args.blueAssignments)
    .filter((offer) =>
      ["earlyPrio", "roamPressure", "objectiveControl"].includes(String(offer.type))
    )
    .reduce((sum, offer) => sum + offer.strength, 0);

  const redLanePrio = offersOf(args.redAssignments)
    .filter((offer) =>
      ["earlyPrio", "roamPressure", "objectiveControl"].includes(String(offer.type))
    )
    .reduce((sum, offer) => sum + offer.strength, 0);

  const maxPrio = Math.max(blueLanePrio, redLanePrio);
  const maxScaling = Math.max(
    args.blueDraft.rangeProfileScore +
    args.blueDraft.protectionScore +
    args.blueDraft.frontlineScore,
    args.redDraft.rangeProfileScore +
    args.redDraft.protectionScore +
    args.redDraft.frontlineScore
  );

  if (maxPrio >= 12 || args.laneVolatility >= 6.8) return "snowball";
  if (maxScaling >= 20 && args.laneVolatility <= 5.4) return "scaling";
  return "standard";
}

function getProfileWeights(profile: MatchProfile) {
  switch (profile) {
    case "snowball":
      return { lane: 1.18, objectives: 1.18, execution: 1.05, late: 0.82, clutch: 0.94 };
    case "scaling":
      return { lane: 0.88, objectives: 0.94, execution: 0.96, late: 1.22, clutch: 1.14 };
    default:
      return { lane: 1, objectives: 1, execution: 1, late: 1, clutch: 1 };
  }
}

/**
 * NEXT_STEPS B6 — efectele de trait care schimbau doar nota jucătorului (buildPlayerScores, calculat după decizie)
 * intră și în puterea jucătorilor pe faze (medie pe cei 5), × traits.phaseEffectScale:
 *   needs_setup (setup-ul celorlalți 4) → mid și late; series_adapter / fast_starter (jocul din serie) → toate fazele;
 *   signature_player: Δfit din amplificarea mastery (applyMasteryToFit cu / fără trait) → toate fazele;
 *   greed / resource_hog: 3 × (greedCarryAmplifier − greedRiskAmplifier), adică deplasările din carryFactor /
 *     mistakeRisk (ceiling vs. greșeli) → mid și late.
 * self_sufficient n-are efect de rating (doar scapă de malusul needs_setup), deci nu adaugă nimic.
 */
function getTeamTraitPhaseEffects(
  roster: Partial<Record<Role, string>>,
  assignments: Partial<Record<Role, string>>,
  gameNumber: number,
  bo: number,
): { early: number; mid: number; late: number } {
  const picks = Object.values(assignments).filter((id): id is string => Boolean(id));
  let setupSum = 0;
  let seriesSum = 0;
  let signatureSum = 0;
  let greedSum = 0;
  for (const role of ROLE_ORDER) {
    const player = getPlayerById(roster[role] ?? "");
    const championId = assignments[role];
    if (!player || !championId) continue;
    setupSum += getSetupRatingEffect(player, teamSetupFor(picks, championId));
    seriesSum += getSeriesRatingEffect(player, gameNumber, bo);
    const baseFit = playerChampionDraftFit(player.id, championId);
    signatureSum += applyMasteryToFit(player, championId, baseFit) - applyMasteryToFit(player, championId, baseFit, true);
    const tags = new Set(getChampionRoleProfile(getChampionById(championId), role)?.tags ?? []);
    const personality = getPlayerPersonalityModifiers(player.id, tags, 0, championId, role);
    greedSum += 3 * (personality.greedCarryAmplifier - personality.greedRiskAmplifier);
  }
  const scale = DRAFT_THINKING_CONFIG.traits.phaseEffectScale / ROLE_ORDER.length;
  const all = seriesSum + signatureSum;
  const midLate = all + setupSum + greedSum;
  // PLAYTEST_2 B5.2: limita pe echipă, după suma pe echipă, înainte de PlayerStr.
  const cap = DRAFT_THINKING_CONFIG.traits.teamPhaseEffectCap;
  const limit = (value: number) => Math.max(-cap, Math.min(cap, value));
  return { early: limit(all * scale), mid: limit(midLate * scale), late: limit(midLate * scale) };
}

/**
 * NEXT_STEPS 8 — Spirit în rezultat (doar echipa controlată; la AI: 0 și 1,0):
 *   modificatorul de Spirit (același ca la notă), media pe cei 5 × spirit.phaseEffectScale → toate fazele;
 *   factorul de variație de Spirit, media pe cei 5 → amplitudinea zgomotului de echipă (faze + rng).
 */
function getTeamSpiritEffects(
  roster: Partial<Record<Role, string>>,
  side: "blue" | "red",
  slugs: { blueTeamSlug: string; redTeamSlug: string },
  controlledTeamSlug: string,
): { phase: number; variance: number } {
  let modSum = 0;
  let varianceSum = 0;
  for (const role of ROLE_ORDER) {
    const playerId = roster[role];
    if (!playerId) {
      varianceSum += 1;
      continue;
    }
    modSum += getSpiritScoreModifier(playerId, side, slugs.blueTeamSlug, slugs.redTeamSlug, controlledTeamSlug);
    varianceSum += getSpiritVarianceFactor(playerId, side, slugs.blueTeamSlug, slugs.redTeamSlug, controlledTeamSlug);
  }
  return {
    phase: (modSum / ROLE_ORDER.length) * DRAFT_THINKING_CONFIG.spirit.phaseEffectScale,
    variance: varianceSum / ROLE_ORDER.length,
  };
}

/**
 * NEXT_STEPS 8 — greșelile de macro (aceleași aruncări ca în notă, rollMacroMistake) în puterea jucătorilor pe
 * mid / late: Σ (−severity, × macroMistakeTeamMultiplier dacă a costat echipa) × macroMistakeScale / 5.
 */
function getTeamMacroMistakeEffect(
  roster: Partial<Record<Role, string>>,
  seriesId: string,
  gameNumber: number,
  side: "blue" | "red",
): number {
  const C = DRAFT_THINKING_CONFIG.simulation;
  let sum = 0;
  for (const role of ROLE_ORDER) {
    const playerId = roster[role];
    if (!playerId) continue;
    const mistake = rollMacroMistake({ player: getPlayerById(playerId), playerId, seriesId, gameNumber, role, side });
    if (mistake.occurred) sum -= mistake.severity * (mistake.affectsTeam ? C.macroMistakeTeamMultiplier : 1);
  }
  return (sum * C.macroMistakeScale) / ROLE_ORDER.length;
}

/** Efectele de trait (B6) + Spirit + greșelile de macro, pe faze. */
function combinePhaseEffects(
  traits: { early: number; mid: number; late: number },
  spirit: number,
  macroMistakes: number,
): { early: number; mid: number; late: number } {
  return { early: traits.early + spirit, mid: traits.mid + spirit + macroMistakes, late: traits.late + spirit + macroMistakes };
}

function computePhaseBreakdown(args: {
  roster: Partial<Record<Role, string>>;
  assignments: Partial<Record<Role, string>>;
  laneScore: number;
  draftPower: number;
  matchProfile: MatchProfile;
  momentum: number;
  seedRoot: string;
  side: "blue" | "red";
  tendencyBonus?: { earlyBonus: number; midBonus: number; lateBonus: number };
  teamfightEdge?: number;
  /** NEXT_STEPS 6b: termenul de poke din mid (siege), deja redus de sustain-ul adversarului. */
  midPokeTerm?: number;
  /** NEXT_STEPS B6: efectele de trait pe rating-ul jucătorilor, ca medie pe echipă, în puterea jucătorilor pe faze. */
  playerTraitEffects?: { early: number; mid: number; late: number };
  /** NEXT_STEPS 8: amplitudinea zgomotului de echipă din faze × media factorului de variație de Spirit (AI: 1). */
  noiseScale?: number;
  /** FRONTLINE_SIDELANE_NEEDS §2.3: sideLaneEdge (getSideLanePhaseTerm), în mid și în late; 0 fără identitatea side-lane. */
  sideLaneTerm?: number;
  /** PLAYTEST_1_FIXES §6 pas 3: „Low damage” pe fază (getDamagePhaseTerms, ≤ 0), în totalul fiecărei faze. */
  damageTerms?: { early: number; mid: number; late: number };
}): PhaseBreakdown {

  const { roster, assignments, laneScore, draftPower, matchProfile, momentum, seedRoot, side, tendencyBonus, teamfightEdge } = args;
  const traitEffects = args.playerTraitEffects ?? { early: 0, mid: 0, late: 0 };
  // PLAYTEST_2 B3: amplitudinea zgomotului pe faze (early / mid / late) × simulation.phaseNoiseScale.
  const noiseScale = (args.noiseScale ?? 1) * DRAFT_THINKING_CONFIG.simulation.phaseNoiseScale;
  const damageTerms = args.damageTerms ?? { early: 0, mid: 0, late: 0 };
  // PLAYTEST_2 B3b/B3c: jucătorii contează și prin diferența față de nivelul median al ligii pe fază (0 la echipa medie).
  // B3c: diferența se ia doar din statistici (getTeamPhaseStrength), fără traitEffects: trait-urile rămân la influența lor.
  const edgeScale: number = DRAFT_THINKING_CONFIG.simulation.phasePlayerEdgeScale;
  const playerEdge = (strength: number, phase: "early" | "mid" | "late") =>
    edgeScale === 0 ? 0 : (strength - getPlayerPhaseStrengthBaseline(phase)) * edgeScale;

  // ─── EARLY (0-15 min): lane + early player/champion power ─────────────
  const earlyStatStr = getTeamPhaseStrength(roster, assignments, "early");
  const earlyPlayerStr = earlyStatStr + traitEffects.early;
  const earlyChampPower = getTeamChampionPhasePower(assignments, "early");
  const earlyTotal = clamp(
    laneScore * 0.38 + earlyPlayerStr * 0.28 + playerEdge(earlyStatStr, "early") + earlyChampPower * DRAFT_THINKING_CONFIG.simulation.phaseChampionWeights.early +
    draftPower * 0.08 + momentum * 0.5 +
    seededNoise(`${seedRoot}:${side}:early`, 0.3 * noiseScale) +
    (tendencyBonus?.earlyBonus ?? 0) +
    damageTerms.early,
    0, 10
  );

  // ─── MID (15-25 min): objectives + carry-over from early ──────────────
  const midStatStr = getTeamPhaseStrength(roster, assignments, "mid");
  const midPlayerStr = midStatStr + traitEffects.mid;
  const midChampPower = getTeamChampionPhasePower(assignments, "mid");
  const earlyCarryOver = (earlyTotal - 5) * 0.2;
  const midTotal = clamp(
    midPlayerStr * 0.30 + playerEdge(midStatStr, "mid") + midChampPower * DRAFT_THINKING_CONFIG.simulation.phaseChampionWeights.mid + draftPower * 0.14 +
    earlyCarryOver + momentum * 0.3 +
    seededNoise(`${seedRoot}:${side}:mid`, 0.28 * noiseScale) +
    (tendencyBonus?.midBonus ?? 0) +
    (teamfightEdge ?? 0) * 0.35 +
    (args.midPokeTerm ?? 0) +
    (args.sideLaneTerm ?? 0) +
    damageTerms.mid,
    0, 10
  );

  // ─── LATE (25+ min): teamfight + clutch + carry-over from mid ─────────
  const lateStatStr = getTeamPhaseStrength(roster, assignments, "late");
  const latePlayerStr = lateStatStr + traitEffects.late;
  const lateChampPower = getTeamChampionPhasePower(assignments, "late");
  const midCarryOver = (midTotal - 5) * 0.15;
  const lateTotal = clamp(
    latePlayerStr * 0.32 + playerEdge(lateStatStr, "late") + lateChampPower * DRAFT_THINKING_CONFIG.simulation.phaseChampionWeights.late + draftPower * 0.12 +
    midCarryOver + momentum * 0.2 +
    seededNoise(`${seedRoot}:${side}:late`, 0.32 * noiseScale) +
    (tendencyBonus?.lateBonus ?? 0) +
    (teamfightEdge ?? 0) * 0.65 +
    (args.sideLaneTerm ?? 0) +
    damageTerms.late,
    0, 10
  );

  return {
    early: { playerStrength: round1(earlyPlayerStr), championPower: round1(earlyChampPower), phaseTotal: round1(earlyTotal) },
    mid: { playerStrength: round1(midPlayerStr), championPower: round1(midChampPower), phaseTotal: round1(midTotal) },
    late: { playerStrength: round1(latePlayerStr), championPower: round1(lateChampPower), phaseTotal: round1(lateTotal) },
  };
}

function getPhaseWeights(profile: MatchProfile) {
  switch (profile) {
    case "snowball": return { early: 0.45, mid: 0.35, late: 0.20 };
    case "scaling": return { early: 0.20, mid: 0.30, late: 0.50 };
    default: return { early: 0.30, mid: 0.35, late: 0.35 };
  }
}


function buildTeamPhaseScores(args: {
  draft: number;
  playerPower: number;
  assignment: number;
  lane: number;
  objectives: number;
  execution: number;
  clutch: number;
  late: number;
  rng: number;
  momentum: number;
  profile?: MatchProfile;
  phases: PhaseBreakdown;
  /** FRONTLINE_SIDELANE_NEEDS §2.3: termenul side-lane din mid / late (pentru factorul separat din „Why it ended”). */
  sideLaneTerm?: number;
  /** PLAYTEST_1_FIXES §6 pas 3: termenul „Low damage” din fiecare fază (factorul separat din „Why it ended”). */
  damageTerms?: { early: number; mid: number; late: number };
}): TeamPhaseScores {
  const weights = getProfileWeights(args.profile ?? "standard");
  const phaseW = getPhaseWeights(args.profile ?? "standard");

  const phaseComposite = clamp(
    args.phases.early.phaseTotal * phaseW.early +
    args.phases.mid.phaseTotal * phaseW.mid +
    args.phases.late.phaseTotal * phaseW.late,
    0, 10
  );

  const categoryTotal = clamp(
    args.draft * 0.22 +              // REBALANCE: was 0.19 — comp matters more
    args.playerPower * DRAFT_THINKING_CONFIG.simulation.playerPowerWeight + // REBALANCE: was 0.12; PLAYTEST_2 B3: în config
    args.assignment * 0.08 +
    args.lane * 0.10 * weights.lane +
    args.objectives * 0.08 * weights.objectives +
    args.execution * 0.08 * weights.execution +
    args.clutch * 0.06 * weights.clutch +
    args.late * 0.05 * weights.late +
    args.momentum +
    args.rng,
    0, 10
  );

  const total = clamp(categoryTotal * 0.60 + phaseComposite * 0.40, 0, 10);

  // FEEDBACK_FIXES §6.1: contribuția fiecărui factor, cu exact ponderile de mai sus (înainte de clamp).
  const category = (value: number, weight: number) => value * weight * 0.60;
  const sideLane = args.sideLaneTerm ?? 0;
  const damage = args.damageTerms ?? { early: 0, mid: 0, late: 0 };
  const contributions: Record<OutcomeFactorKey, number> = {
    draft: category(args.draft, 0.22),
    players: category(args.playerPower, DRAFT_THINKING_CONFIG.simulation.playerPowerWeight),
    mastery: category(args.assignment, 0.08),
    lane: category(args.lane, 0.10 * weights.lane),
    objectives: category(args.objectives, 0.08 * weights.objectives),
    execution: category(args.execution, 0.08 * weights.execution),
    clutch: category(args.clutch, 0.06 * weights.clutch),
    late: category(args.late, 0.05 * weights.late),
    momentum: category(args.momentum, 1),
    variance: category(args.rng, 1),
    // §2.3 / §6 pas 3: partea side-lane (mid / late) și „Low damage” (pe faze) apar ca factori separați
    // (suma contribuțiilor rămâne aceeași).
    early: (args.phases.early.phaseTotal - damage.early) * phaseW.early * 0.40,
    mid: (args.phases.mid.phaseTotal - sideLane - damage.mid) * phaseW.mid * 0.40,
    lateFights: (args.phases.late.phaseTotal - sideLane - damage.late) * phaseW.late * 0.40,
    sideLane: sideLane * (phaseW.mid + phaseW.late) * 0.40,
    lowDamage: (damage.early * phaseW.early + damage.mid * phaseW.mid + damage.late * phaseW.late) * 0.40,
  };
  const totalRaw = Object.values(contributions).reduce((sum, value) => sum + value, 0);

  return {
    momentum: round1(args.momentum),
    rng: round1(args.rng),
    sideLane: round1(sideLane),
    ...(damage.early || damage.mid || damage.late ? { damageTerms: damage } : {}),
    totalRaw,
    contributions,
    draft: round1(args.draft),
    playerPower: round1(args.playerPower),
    assignment: round1(args.assignment),
    lane: round1(args.lane),
    objectives: round1(args.objectives),
    execution: round1(args.execution),
    clutch: round1(args.clutch),
    late: round1(args.late),
    total: round1(total),
    phases: args.phases,
  };
}


function determineFlow(
  blueTotal: number,
  redTotal: number,
  laneGap: number,
  volatility: number,
  bluePhases?: PhaseBreakdown,
  redPhases?: PhaseBreakdown
) {
  const diff = Math.abs(blueTotal - redTotal);

  if (bluePhases && redPhases) {
    const earlyGap = Math.abs(bluePhases.early.phaseTotal - redPhases.early.phaseTotal);
    const lateGap = Math.abs(bluePhases.late.phaseTotal - redPhases.late.phaseTotal);
    const earlyWinner = bluePhases.early.phaseTotal > redPhases.early.phaseTotal ? "blue" : "red";
    const lateWinner = bluePhases.late.phaseTotal > redPhases.late.phaseTotal ? "blue" : "red";

    if (earlyGap >= 1.5 && lateGap >= 1.0 && earlyWinner !== lateWinner) return "comeback" as const;
    if (earlyGap >= 1.8 && diff >= 1.2) return "stomp" as const;
    if (earlyGap <= 0.4 && lateGap <= 0.4 && diff <= 0.5) return "late-decider" as const;
  }

  if (diff >= 1.8 && laneGap >= 1.2) return "stomp" as const;
  if (diff >= 1.1) return "controlled" as const;
  if (volatility >= 6.5 && diff <= 0.8) return "comeback" as const;
  if (diff <= 0.45) return "late-decider" as const;
  return "back-and-forth" as const;
}


const LATE_REASONS = new Set(["late game scaling advantage", "stronger late-game closeout"]);
const EARLY_REASONS = new Set(["early game dominance", "stronger lane phase"]);
const STOMP_FIRST_REASONS = new Set(["early game dominance", "stronger lane phase", "mid game control", "cleaner objective setup"]);
const LATE_REASON_FLOWS = new Set<MatchFlowLabel>(["late-decider", "comeback", "back-and-forth"]);

function buildReason(args: {
  winnerSide: "blue" | "red";
  blueScores: TeamPhaseScores;
  redScores: TeamPhaseScores;
  flow: MatchFlowLabel;
  minutes: number;
}) {
  const winner = args.winnerSide === "blue" ? args.blueScores : args.redScores;
  const loser = args.winnerSide === "blue" ? args.redScores : args.blueScores;

  const deltas = [
    { value: winner.draft - loser.draft, label: "better draft value" },
    { value: winner.playerPower - loser.playerPower, label: "stronger player level" },
    { value: winner.lane - loser.lane, label: "stronger lane phase" },
    { value: winner.objectives - loser.objectives, label: "cleaner objective setup" },
    { value: winner.execution - loser.execution, label: "easier execution" },
    { value: winner.clutch - loser.clutch, label: "better clutch under pressure" },
    { value: winner.late - loser.late, label: "stronger late-game closeout" },
    { value: winner.phases.early.phaseTotal - loser.phases.early.phaseTotal, label: "early game dominance" },
    { value: winner.phases.mid.phaseTotal - loser.phases.mid.phaseTotal, label: "mid game control" },
    { value: winner.phases.late.phaseTotal - loser.phases.late.phaseTotal, label: "late game scaling advantage" },
  ].sort((a, b) => b.value - a.value);

  // GAME_FLOW_CONSISTENCY §3: doar motivele care se potrivesc cu flow-ul și cu durata.
  const config = DRAFT_THINKING_CONFIG.gameFlow;
  const allowed = deltas.filter((entry) => {
    if (LATE_REASONS.has(entry.label)) return args.minutes >= config.lateReasonMinMinutes && LATE_REASON_FLOWS.has(args.flow);
    if (EARLY_REASONS.has(entry.label)) return args.flow !== "comeback";
    return true;
  });
  if (args.flow === "stomp" && args.minutes < config.stompEarlyReasonMaxMinutes) {
    const first = allowed.find((entry) => STOMP_FIRST_REASONS.has(entry.label));
    if (first) {
      const second = allowed.find((entry) => entry !== first);
      return [first, second].filter(Boolean).map((entry) => entry!.label).join(" + ");
    }
  }
  return allowed
    .slice(0, 2)
    .map((entry) => entry.label)
    .join(" + ");
}


/** PLAYTEST_1_FIXES §2.3 — ce trebuie nota finală din calculul de performanță (evenimente, greșeli de macro). */
type RatingMeta = { isCarryEvent: boolean; isThrowEvent: boolean; macroMistake: boolean; macroMistakeAffectsTeam: boolean };

/**
 * PLAYTEST_1_FIXES §2.3 — nota finală, după KDA: performanceWeight × performanceScore + statlineWeight × statlineScore,
 * cu coada de sus comprimată (peste compressionStart) și cea de jos ca înainte (sub 2,2); apoi eticheta.
 */
function finalizePlayerRatings(playerScores: PlayerGameScore[], winnerSide: "blue" | "red", meta: Map<string, RatingMeta>) {
  const R = KDA_CONFIG.rating;
  const teamKills = { blue: 0, red: 0 };
  for (const entry of playerScores) teamKills[entry.side] += entry.kills;
  for (const entry of playerScores) {
    const flags = meta.get(`${entry.side}:${entry.playerId}`);
    const isWinner = entry.side === winnerSide;
    const statline = computeStatlineScore(entry, teamKills[entry.side], isWinner);
    // §11: offset-ul pe rol al notei de performanță (doar aici, nu la KDA).
    const performance = entry.score - (R.rolePerformanceOffset[entry.role as Role] ?? 0);
    let score = R.performanceWeight * performance + R.statlineWeight * statline;
    if (score > R.compressionStart) score = R.compressionStart + Math.log(1 + (score - R.compressionStart)) * R.compressionFactor;
    if (score < 2.2) score = 2.2 - Math.log(1 + (2.2 - score)) * 0.55;
    score = round1(clamp(score, 1, 10));

    // Etichetele, cu pragurile mutate pe noua scală (media ~6,5 în loc de ~7,8).
    let note = "solid game";
    if (flags?.macroMistakeAffectsTeam) note = "cost the team";
    else if (flags?.macroMistake) note = "macro mistake";
    else if (flags?.isCarryEvent && score >= 8.6) note = "hard carry";
    else if (flags?.isThrowEvent && score <= 4.2) note = "threw the game";
    else if (score >= 8.6) note = "exceptional";
    else if (score >= 7.8) note = "high impact";
    else if (score >= 7.0) note = "strong performance";
    else if (score >= 6.2) note = "stable";
    else if (score >= 5.4) note = "quiet game";
    else if (score >= 4.5) note = "struggled";
    else note = "major liability";
    entry.score = score;
    entry.note = note;
  }
}

function buildPlayerScores(args: {
  winnerSide: "blue" | "red";
  blueRoster: Partial<Record<Role, string>>;
  redRoster: Partial<Record<Role, string>>;
  assignmentsBlue: Partial<Record<Role, string>>;
  assignmentsRed: Partial<Record<Role, string>>;
  blueDraftScore: number;
  redDraftScore: number;
  lane: ReturnType<typeof evaluateLanePhase>;
  closeness: number;
  seriesId: string;
  gameNumber: number;
  /** PLAYER_TRAITS §7.4 — lungimea seriei (efectele de serie). */
  bo: number;
  // UPGRADE 10+11: team totals for win dominance + bad team performance
  scoreDiff: number;
  blueTeamTotal: number;
  redTeamTotal: number;
  // SPIRIT: needed to gate spirit modifier to controlled team only
  blueTeamSlug: string;
  redTeamSlug: string;
  controlledTeamSlug: string;
  /** PLAYTEST_1_FIXES §2.3: ce trebuie nota finală (după KDA): evenimentele și greșelile de macro, pe `side:playerId`. */
  ratingMeta: Map<string, RatingMeta>;
}): PlayerGameScore[] {
  const result: PlayerGameScore[] = [];

  for (const role of ROLE_ORDER) {
    const laneData = args.lane.roles.find((entry) => entry.role === role) ?? null;

    const entries = [
      {
        side: "blue" as const,
        playerId: args.blueRoster[role] ?? null,
        championId: args.assignmentsBlue[role] ?? null,
        laneScore: laneData?.blueScore ?? 5,
        draftScore: args.blueDraftScore,
      },
      {
        side: "red" as const,
        playerId: args.redRoster[role] ?? null,
        championId: args.assignmentsRed[role] ?? null,
        laneScore: laneData?.redScore ?? 5,
        draftScore: args.redDraftScore,
      },
    ];

    for (const entry of entries) {
      if (!entry.playerId || !entry.championId) continue;

      const player = getPlayerById(entry.playerId);
      const champion = getChampionById(entry.championId);
      if (!player || !champion) continue;

      const baseFit = playerChampionDraftFit(entry.playerId, entry.championId);
      // ── MASTERY: scale fit by champion mastery (single channel into sim) ────
      const fit = applyMasteryToFit(player, entry.championId, baseFit);

      // ── MASTERY: variance factor (consistent execution for high mastery) ────
      const masteryVariance = getMasteryVarianceFactor(player, entry.championId);
      // ── SPIRIT: variance factor (motivated → consistent, on-edge → unstable)
      // Returns 1.0 for non-controlled-team players, so it's a no-op for AI.
      const spiritVariance = getSpiritVarianceFactor(
        entry.playerId,
        entry.side,
        args.blueTeamSlug,
        args.redTeamSlug,
        args.controlledTeamSlug,
      );
      const effectiveVariance = masteryVariance * spiritVariance;
      const champRoleProfile = getChampionRoleProfile(getChampionById(entry.championId), role);
      // Scorurile de jucător relativ la ligă (10 = jucătorul median, vezi skillAtLegacyBaseline).
      const clutch = playerSkill("clutch", entry.playerId);
      const execution = playerSkill("execution", entry.playerId);
      const laning = playerSkill("laning", entry.playerId);
      const macro = playerSkill("macro", entry.playerId);
      // PLAYER_TRAITS §7.4: setup-ul celorlalți 4 (needs_setup / self_sufficient) și evoluția în serie.
      const teamPicks = Object.values(entry.side === "blue" ? args.assignmentsBlue : args.assignmentsRed);
      const setup = teamSetupFor(teamPicks, entry.championId);
      const traitModifier = getSetupRatingEffect(player, setup) + getSeriesRatingEffect(player, args.gameNumber, args.bo);
      const teamfight = playerSkill(
        "teamfight",
        entry.playerId,
        // NEXT_STEPS B4: termenul setupDependence din teamfight e condiționat de setup-ul echipei (fost flag, acum mereu).
        playerTeamfightScore(entry.playerId, setupDependenceFactor(player, setup)),
      );
      const consistency = playerSkill("consistency", entry.playerId);
      const archetypeFit = playerChampionArchetypeFit(entry.playerId, entry.championId);
      const earlyAlign = getPhaseIdentityAlignment(entry.playerId, entry.championId, role, "early");
      const midAlign = getPhaseIdentityAlignment(entry.playerId, entry.championId, role, "mid");
      const lateAlign = getPhaseIdentityAlignment(entry.playerId, entry.championId, role, "late");
      const phaseAlignMod = (earlyAlign * 0.3 + midAlign * 0.35 + lateAlign * 0.35) * 0.15;
      const starPower = computeStarPower(entry.playerId);
      const champProfile = getChampionRoleProfile(getChampionById(entry.championId), role);
      const champTags = new Set(champProfile?.tags ?? []);
      const personality = getPlayerPersonalityModifiers(entry.playerId, champTags, args.closeness, entry.championId, role);

      // ═══ PLAYER RATING v2: match performance first ═══════════════════
      //
      // The previous formula used 5.0 as the baseline for permanent player
      // attributes. Because pro players are usually well above 5, almost every
      // modifier became positive and teammates converged toward the same high
      // rating after a win.
      //
      // Here permanent talent is measured against a pro-level baseline while
      // lane performance + individual match variance carry more weight.
      // PLAYTEST_1_FIXES §2.3 (pas A): scorurile de jucător sunt relative la ligă, cu 10 = jucătorul median
      // (skillAtLegacyBaseline), deci și baza e 10. Cu 7 (scala veche), jucătorul median primea gratuit ~+1 la notă.
      const proBaseline = 10.0;

      // Every player gets an independent "game-day" roll.
      const personalRng = seededNoise(
        `${args.seriesId}:g${args.gameNumber}:${role}:${entry.side}:${entry.playerId}:personal`,
        0.85 * personality.volatilityRngScale * effectiveVariance
      );

      // Winning matters, but it no longer gives everybody a near-full grade.
      const dominance = clamp(Math.abs(args.scoreDiff) / 3, 0, 1);
      const baseWinSwing = entry.side === args.winnerSide ? 0.45 : -0.35;
      const winModifier = baseWinSwing * (0.55 + dominance * 0.65);

      // Match-specific performance is intentionally stronger than static talent.
      const laneModifier = (entry.laneScore - 5) * 0.34;
      const draftModifier = (entry.draftScore - 5) * 0.06;

      // Permanent player/champion quality improves the expected rating, but
      // only relative to a realistic pro baseline.
      const fitModifier = (fit - 6.5) * 0.10;
      const executionModifier = (execution - proBaseline) * 0.05;
      const clutchModifier = (clutch - proBaseline) * 0.04;
      const laneSkillModifier = (laning - proBaseline) * 0.05;
      const macroModifier = (macro - proBaseline) * 0.04;
      const teamfightModifier = (teamfight - proBaseline) * 0.05;
      const consistencyModifier = (consistency - proBaseline) * 0.03;
      const archetypeModifier = (archetypeFit - 6.5) * 0.06;
      const closeGameModifier =
        args.closeness *
        (clutch - proBaseline) *
        0.05 *
        personality.composureClutchScale;
      const starModifier = (starPower - proBaseline) * 0.06;

      // Champion-specific execution variance stays smaller than the personal roll.
      const rng = seededNoise(
        `${args.seriesId}:g${args.gameNumber}:${role}:${entry.side}:${entry.playerId}:${entry.championId}`,
        0.24 * personality.volatilityRngScale * effectiveVariance
      );

      const impact = clamp(
        entry.laneScore * 0.24 +
        fit * 0.14 +
        clutch * 0.11 +
        execution * 0.14 +
        teamfight * 0.15 +
        macro * 0.08 +
        starPower * 0.14,
        0,
        10
      );

      const stability = clamp(
        fit * 0.24 +
        execution * 0.22 +
        clutch * 0.16 +
        consistency * 0.25 +
        archetypeFit * 0.13,
        0,
        10
      );

      const carryFactor = clamp(
        impact * 0.44 +
        starPower * 0.15 +
        laning * 0.13 +
        teamfight * 0.16 +
        archetypeFit * 0.12 +
        personality.greedCarryAmplifier * 3,
        0,
        10
      );

      const mistakeRisk = clamp(
        10 -
          (execution * 0.30 +
            fit * 0.21 +
            clutch * 0.15 +
            consistency * 0.20 +
            macro * 0.14) +
          personality.greedRiskAmplifier * 3,
        0,
        10
      );

      // Carry/throw games are meaningful outliers. A winner can still have a
      // genuinely poor individual match; a loser can still hard-carry.
      let carryEventBonus = 0;
      let throwEventPenalty = 0;

      const isCarryEvent = carryFactor >= 7.8 && personalRng > 0.45;
      const isThrowEvent = mistakeRisk >= 5.8 && personalRng < -0.45;

      if (isCarryEvent) {
        carryEventBonus = entry.side === args.winnerSide ? 0.90 : 0.55;
      }

      if (isThrowEvent) {
        throwEventPenalty = entry.side === args.winnerSide ? -0.85 : -1.15;
      }

      // Team context is deliberately small; it should not homogenize all five
      // player ratings.
      const teamTotal =
        entry.side === "blue" ? args.blueTeamTotal : args.redTeamTotal;
      const teamPerformanceMod = clamp(
        (teamTotal - 5.5) * 0.06,
        -0.22,
        0.22
      );

      const macroMistake = rollMacroMistake({
        player,
        playerId: entry.playerId,
        seriesId: args.seriesId,
        gameNumber: args.gameNumber,
        role,
        side: entry.side,
      });
      const macroMistakePenalty = macroMistake.occurred
        ? -macroMistake.severity
        : 0;

      // Mastery helps execution, but it should not automatically inflate a
      // post-game rating by a full point.
      const rawMastery = getChampionMasteryBonus(
        entry.playerId,
        entry.championId
      );
      const masteryBonus =
        rawMastery * (entry.side === args.winnerSide ? 0.30 : 0.20);

      const rawScore =
        5.35 +
        winModifier +
        teamPerformanceMod +
        laneModifier +
        draftModifier +
        fitModifier +
        executionModifier +
        clutchModifier +
        laneSkillModifier +
        macroModifier +
        teamfightModifier +
        consistencyModifier +
        archetypeModifier +
        phaseAlignMod +
        closeGameModifier +
        starModifier +
        personalRng +
        carryEventBonus +
        throwEventPenalty +
        macroMistakePenalty +
        masteryBonus +
        traitModifier +
        rng;

      // ── SPIRIT: score modifier (controlled team only, returns 0 for AI)
      // PLAYTEST_1_FIXES §2.3: se adună înainte de compresie (compresia e pe nota finală, după KDA).
      const spiritMod = getSpiritScoreModifier(
        entry.playerId,
        entry.side,
        args.blueTeamSlug,
        args.redTeamSlug,
        args.controlledTeamSlug,
      );

      // PLAYTEST_1_FIXES §2.3: performanceScore = nota de dinainte de KDA; intră în generatorul de KDA. Nota afișată,
      // eticheta și MVP-ul se calculează după KDA (finalizePlayerRatings).
      const score = clamp(rawScore + spiritMod, 1, 10);
      args.ratingMeta.set(`${entry.side}:${entry.playerId}`, {
        isCarryEvent,
        isThrowEvent,
        macroMistake: macroMistake.occurred,
        macroMistakeAffectsTeam: macroMistake.occurred && macroMistake.affectsTeam,
      });
      const note = "";

      result.push({
        side: entry.side,
        role,
        playerId: entry.playerId,
        playerName: player.name,
        championId: entry.championId || "unknown",
        championName: champion.name,
        score: round1(score),
        laneScore: round1(entry.laneScore),
        draftFit: round1(fit),
        clutch: round1(clutch),
        impact: round1(impact),
        stability: round1(stability),
        carryFactor: round1(carryFactor),
        mistakeRisk: round1(mistakeRisk),
        note,
        kills: 0,
        deaths: 0,
        assists: 0,
        kda: 0,
      });
    }
  }

  return result.sort((a, b) => {
    const sideOrder = a.side.localeCompare(b.side);
    if (sideOrder !== 0) return sideOrder;
    return ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role);
  });
}

/**
 * PLAYTEST_1_FIXES §9 — un rând în jurnalul de joc pe jucător. INTERNATIONALS §2: competiția și stage-ul din
 * definiția seriei (fallback pentru seriile vechi: liga echipei, „playoff” în id); anul și split-ul din calendar.
 */
function recordGameLog(args: {
  playerScores: PlayerGameScore[];
  blueTeamSlug: string;
  redTeamSlug: string;
  winnerSide: "blue" | "red";
  mvpPlayerId: string | null;
  seriesId: string;
  gameNumber: number;
  /** INTERNATIONALS §2: din definiția seriei; lipsesc doar la seriile salvate înainte de §2. */
  competition?: Competition;
  stage?: GameStage;
}) {
  if (typeof window === "undefined") return;
  const competition = args.competition ?? inferSeriesCompetition(args.blueTeamSlug, args.seriesId);
  const { year, split } = getCurrentSplitInfo();
  const stage = args.stage ?? inferSeriesStage(args.seriesId);
  recordGameLogRows(
    args.playerScores.map((entry) => {
      const isBlue = entry.side === "blue";
      return {
        playerId: entry.playerId,
        teamSlug: isBlue ? args.blueTeamSlug : args.redTeamSlug,
        role: entry.role,
        championId: entry.championId,
        opponentTeamSlug: isBlue ? args.redTeamSlug : args.blueTeamSlug,
        side: entry.side,
        kills: entry.kills,
        deaths: entry.deaths,
        assists: entry.assists,
        score: entry.score,
        result: entry.side === args.winnerSide ? "win" : "loss",
        isGameMvp: entry.playerId === args.mvpPlayerId,
        competition,
        stage,
        seriesId: args.seriesId,
        gameNumber: args.gameNumber,
        year,
        split,
      };
    }),
  );
}

export function simulateFullMatch(input: MatchSimulationInput): DraftSimulationResult {
  const blueRoster = getTeamRoster(input.series.blueTeamSlug, input.save);
  const redRoster = getTeamRoster(input.series.redTeamSlug, input.save);

  // Rolurile hotărâte în draft (swap-urile userului, rolurile AI de la pick); altfel rezolvate cu rolurile blocate.
  const assignmentsBlue = assignmentsCoverPicks(input.game.assignmentsBlue, input.game.picksBlue)
    ? input.game.assignmentsBlue
    : resolveRoleAssignments(input.game.picksBlue, blueRoster, input.game.pickRolesBlue);
  const assignmentsRed = assignmentsCoverPicks(input.game.assignmentsRed, input.game.picksRed)
    ? input.game.assignmentsRed
    : resolveRoleAssignments(input.game.picksRed, redRoster, input.game.pickRolesRed);

  const blueChampionIds = Object.values(assignmentsBlue).filter(Boolean) as string[];
  const redChampionIds = Object.values(assignmentsRed).filter(Boolean) as string[];
  // Paralel cu *ChampionIds (aceeași ordine de iterare) — pentru statisticile pe rol.
  const blueChampionRoles = (Object.keys(assignmentsBlue) as Role[]).filter((role) => assignmentsBlue[role]);
  const redChampionRoles = (Object.keys(assignmentsRed) as Role[]).filter((role) => assignmentsRed[role]);

  const blueDraftEval = evaluateTeamDraft({
    side: "blue",
    team: getTeamBySlug(input.series.blueTeamSlug) ?? null,
    roster: blueRoster,
    playersById,
    championIds: blueChampionIds,
    enemyChampionIds: redChampionIds,
    championMap,
    assignments: assignmentsBlue,
    enemyAssignments: assignmentsRed,
    enemyRoster: redRoster,
    unavailableChampionIds: [...input.game.bansBlue, ...input.game.bansRed],
  });

  const redDraftEval = evaluateTeamDraft({
    side: "red",
    team: getTeamBySlug(input.series.redTeamSlug) ?? null,
    roster: redRoster,
    playersById,
    championIds: redChampionIds,
    enemyChampionIds: blueChampionIds,
    championMap,
    assignments: assignmentsRed,
    enemyAssignments: assignmentsBlue,
    enemyRoster: blueRoster,
    unavailableChampionIds: [...input.game.bansBlue, ...input.game.bansRed],
  });

  const bluePlayerPower = evaluatePlayerPower(blueRoster, assignmentsBlue);
  const redPlayerPower = evaluatePlayerPower(redRoster, assignmentsRed);

  const lane = evaluateLanePhase({
    blueRoster,
    redRoster,
    assignmentsBlue,
    assignmentsRed,
    // PLAYER_TRAITS §7.3: cine a ales primul pe fiecare lane, din secvența de pick-uri a jocului.
    laneOrder: {
      blue: getLaneOrder(input.game, "blue", { blue: assignmentsBlue, red: assignmentsRed }),
      red: getLaneOrder(input.game, "red", { blue: assignmentsBlue, red: assignmentsRed }),
    },
    // PLAYER_TRAITS §7.4: series_adapter care a pierdut lane-ul contra aceluiași jucător în jocul anterior.
    adapted: {
      blue: adaptedRoles(input.series, input.game, blueRoster, redRoster),
      red: adaptedRoles(input.series, input.game, redRoster, blueRoster),
    },
  });

  // UPGRADE 13: Jungle pathing events — discrete ganks modify lane scores
  const jungleEvents = simulateJunglePathing({
    blueJunglerId: assignmentsBlue.jungle ?? null,
    redJunglerId: assignmentsRed.jungle ?? null,
    blueLaneScores: {
      top: lane.roles.find((r) => r.role === "top")?.blueScore ?? 5,
      mid: lane.roles.find((r) => r.role === "mid")?.blueScore ?? 5,
      bot: lane.roles.find((r) => r.role === "adc")?.blueScore ?? 5,
    },
    redLaneScores: {
      top: lane.roles.find((r) => r.role === "top")?.redScore ?? 5,
      mid: lane.roles.find((r) => r.role === "mid")?.redScore ?? 5,
      bot: lane.roles.find((r) => r.role === "adc")?.redScore ?? 5,
    },
    blueJunglerMacro: playerSkill("macro", blueRoster.jungle ?? null),
    redJunglerMacro: playerSkill("macro", redRoster.jungle ?? null),
    seriesId: input.series.seriesId,
    gameNumber: input.game.number,
  });

  // Apply gank swings to lane roles
  for (const entry of lane.roles) {
    if (entry.role === "top") {
      entry.blueScore = clamp(entry.blueScore + jungleEvents.blueTopSwing, 0, 10);
      entry.redScore = clamp(entry.redScore + jungleEvents.redTopSwing, 0, 10);
    } else if (entry.role === "mid") {
      entry.blueScore = clamp(entry.blueScore + jungleEvents.blueMidSwing, 0, 10);
      entry.redScore = clamp(entry.redScore + jungleEvents.redMidSwing, 0, 10);
    } else if (entry.role === "adc" || entry.role === "support") {
      // Bot = adc + support share the swing
      entry.blueScore = clamp(entry.blueScore + jungleEvents.blueBotSwing * 0.5, 0, 10);
      entry.redScore = clamp(entry.redScore + jungleEvents.redBotSwing * 0.5, 0, 10);
    }
  }

  // Recompute lane totals from updated role scores
  lane.blueScore = round1((lane.roles.reduce((s, r) => s + r.blueScore, 0)) / lane.roles.length);
  lane.redScore = round1((lane.roles.reduce((s, r) => s + r.redScore, 0)) / lane.roles.length);

  const blueAssignment = teamAssignmentQuality(blueRoster, assignmentsBlue);
  const redAssignment = teamAssignmentQuality(redRoster, assignmentsRed);

  const blueObjectives = objectiveControlScore(blueChampionIds);
  const redObjectives = objectiveControlScore(redChampionIds);

  // COMP_ATTRIBUTES_EXPANSION §2.2: ≥ 3 carry-uri care vor gold → execution mai mic (gold împărțit).
  const blueExecution = applyResourceConflict(computeExecutionTeamScore(blueRoster, assignmentsBlue), assignmentsBlue, blueRoster);
  const redExecution = applyResourceConflict(computeExecutionTeamScore(redRoster, assignmentsRed), assignmentsRed, redRoster);

  const blueClutch = computeClutchTeamScore(blueRoster);
  const redClutch = computeClutchTeamScore(redRoster);

  const blueLate = lateGameScore(
    blueChampionIds,
    Object.values(blueRoster).filter(Boolean) as string[],
    blueChampionRoles
  );
  const redLate = lateGameScore(
    redChampionIds,
    Object.values(redRoster).filter(Boolean) as string[],
    redChampionRoles
  );

  // ─── MUSTWITH COHESION BONUS ──────────────────────────────────────────────
  // Teams with completed mustWith pairs get a small simulation bonus (+0.4 max)
  // representing improved team coordination.
  function getMustWithCohesionBonus(assignments: Partial<Record<Role, string>>): number {
    const cohesion = MUSTWITH_CONFIG.simulationCohesion;
    const bonus = getCompletedMustWithPairs(assignments).reduce(
      (sum, pair) => sum + (pair.isBotPair ? cohesion.bot : cohesion.other),
      0
    );
    return clamp(bonus, 0, cohesion.cap);
  }

  const blueMustWithBonus = getMustWithCohesionBonus(assignmentsBlue);
  const redMustWithBonus = getMustWithCohesionBonus(assignmentsRed);

  // DRAFT_SIM_ALIGNMENT §2.2: fără playerPower (nivelul jucătorilor e deja în faze și în categorii).
  const blueDraftComposite = clamp(
    blueDraftEval.draftPower * DRAFT_THINKING_CONFIG.simulation.draftComposite.draftPower +
    computeMetaAverage(assignmentsBlue) * DRAFT_THINKING_CONFIG.simulation.draftComposite.meta +
    blueMustWithBonus,
    0,
    10
  );
  const redDraftComposite = clamp(
    redDraftEval.draftPower * DRAFT_THINKING_CONFIG.simulation.draftComposite.draftPower +
    computeMetaAverage(assignmentsRed) * DRAFT_THINKING_CONFIG.simulation.draftComposite.meta +
    redMustWithBonus,
    0,
    10
  );

  const seedRoot = `${input.series.seriesId}:${input.game.number}`;
  const volatility = round1(
    clamp(lane.volatility * 0.55 + Math.abs(blueExecution - redExecution) * 0.45, 1, 10)
  );
  // Team slugs pentru Spirit (doar echipa controlată); reflectă schimbările de side din serie.
  const gameTeamSlugs = getGameTeamSlugsForGameNumber(input.series, input.game.number);
  const controlledTeamSlug = input.save?.controlledTeamSlug ?? "";
  // NEXT_STEPS 8: Spirit (modificator + variație) și greșelile de macro decid și ele meciul.
  const blueSpirit = getTeamSpiritEffects(blueRoster, "blue", gameTeamSlugs, controlledTeamSlug);
  const redSpirit = getTeamSpiritEffects(redRoster, "red", gameTeamSlugs, controlledTeamSlug);
  const blueMacroMistakes = getTeamMacroMistakeEffect(blueRoster, input.series.seriesId, input.game.number, "blue");
  const redMacroMistakes = getTeamMacroMistakeEffect(redRoster, input.series.seriesId, input.game.number, "red");
  const blueRng = seededNoise(`${seedRoot}:blue`, (0.30 + volatility * 0.018) * blueSpirit.variance);
  const redRng = seededNoise(`${seedRoot}:red`, (0.30 + volatility * 0.018) * redSpirit.variance);
  const matchProfile = determineMatchProfile({
    blueAssignments: assignmentsBlue,
    redAssignments: assignmentsRed,
    blueDraft: blueDraftEval,
    redDraft: redDraftEval,
    laneVolatility: volatility,
  });

  // FIX MOMENTUM: calculam bonusul psihologic bazat pe jocurile anterioare
  const blueMomentum = computeSeriesMomentum(input.series, "blue", input.game.number);
  const redMomentum = computeSeriesMomentum(input.series, "red", input.game.number);
  const blueChemistry = computeTeamChemistry(blueRoster);
  const redChemistry = computeTeamChemistry(redRoster);

  // UPGRADE 4: chemistry adjusts objectives and clutch
  const blueObjectivesAdj = round1(clamp(blueObjectives + blueChemistry.leadershipBonus, 0, 10));
  const redObjectivesAdj = round1(clamp(redObjectives + redChemistry.leadershipBonus, 0, 10));
  const blueClutchAdj = round1(clamp(blueClutch + blueChemistry.communicationBonus, 0, 10));
  const redClutchAdj = round1(clamp(redClutch + redChemistry.communicationBonus, 0, 10));
  const teamfight = evaluateTeamfight({
    blueAssignments: assignmentsBlue,
    redAssignments: assignmentsRed,
  });

  const blueTendencyEvents = computeTendencyEvents({
    roster: blueRoster,
    assignments: assignmentsBlue,
    enemyRoster: redRoster,
    enemyAssignments: assignmentsRed,
    seedRoot,
    side: "blue",
  });

  const redTendencyEvents = computeTendencyEvents({
    roster: redRoster,
    assignments: assignmentsRed,
    enemyRoster: blueRoster,
    enemyAssignments: assignmentsBlue,
    seedRoot,
    side: "red",
  });

  // FRONTLINE_SIDELANE_NEEDS §2.3: sideLaneEdge doar dacă una dintre echipe are identitatea dominantă side-lane.
  const sideLaneActive = blueDraftEval.compIdentity === "side-lane" || redDraftEval.compIdentity === "side-lane";
  const blueSideLaneTerm = getSideLanePhaseTerm(assignmentsBlue, assignmentsRed, sideLaneActive);
  const redSideLaneTerm = getSideLanePhaseTerm(assignmentsRed, assignmentsBlue, sideLaneActive);

  // PLAYTEST_1_FIXES §6 pas 3: echipa sub pragul de damage pe o fază pierde din totalul fazei.
  const blueDamageTerms = getDamagePhaseTerms(assignmentsBlue, getChampionById);
  const redDamageTerms = getDamagePhaseTerms(assignmentsRed, getChampionById);

  const bluePhases = computePhaseBreakdown({
    roster: blueRoster,
    assignments: assignmentsBlue,
    laneScore: lane.blueScore,
    draftPower: blueDraftComposite,
    matchProfile,
    momentum: blueMomentum,
    seedRoot,
    side: "blue",
    tendencyBonus: blueTendencyEvents,
    teamfightEdge: teamfight.blueTeamfightEdge,
    playerTraitEffects: combinePhaseEffects(
      getTeamTraitPhaseEffects(blueRoster, assignmentsBlue, input.game.number, input.series.bo),
      blueSpirit.phase,
      blueMacroMistakes,
    ),
    noiseScale: blueSpirit.variance,
    midPokeTerm: getMidPokeTerm(assignmentsBlue, assignmentsRed),
    sideLaneTerm: blueSideLaneTerm,
    damageTerms: blueDamageTerms,
  });

  const redPhases = computePhaseBreakdown({
    roster: redRoster,
    assignments: assignmentsRed,
    laneScore: lane.redScore,
    draftPower: redDraftComposite,
    matchProfile,
    momentum: redMomentum,
    seedRoot,
    side: "red",
    tendencyBonus: redTendencyEvents,
    teamfightEdge: teamfight.redTeamfightEdge,
    playerTraitEffects: combinePhaseEffects(
      getTeamTraitPhaseEffects(redRoster, assignmentsRed, input.game.number, input.series.bo),
      redSpirit.phase,
      redMacroMistakes,
    ),
    noiseScale: redSpirit.variance,
    midPokeTerm: getMidPokeTerm(assignmentsRed, assignmentsBlue),
    sideLaneTerm: redSideLaneTerm,
    damageTerms: redDamageTerms,
  });

  // UPGRADE 12: Lane snowball — early advantage carries into mid/late (capped)
  const snowball = computeLaneSnowball({
    blueEarlyScore: bluePhases.early.phaseTotal,
    redEarlyScore: redPhases.early.phaseTotal,
    blueMidScore: bluePhases.mid.phaseTotal,
    redMidScore: redPhases.mid.phaseTotal,
  });

  // Apply snowball swings to mid/late phase totals
  bluePhases.mid.phaseTotal += snowball.midSwing.blue;
  redPhases.mid.phaseTotal += snowball.midSwing.red;
  bluePhases.late.phaseTotal += snowball.lateSwing.blue;
  redPhases.late.phaseTotal += snowball.lateSwing.red;

  // Simplified version: team-level average power spike multiplier
  const applyPowerSpikes = (assignments: Partial<Record<Role, string>>, phase: "early" | "mid" | "late") => {
    const multipliers = ROLE_ORDER.map((role) => {
      const champId = assignments[role];
      return champId ? getChampionPowerSpikeMultiplier(champId, phase) : 1.0;
    });
    const avgMult = multipliers.reduce((sum, m) => sum + m, 0) / multipliers.length;
    return avgMult;
  };

  // UPGRADE 13: Draft spike windows — team with bigger spike in phase gains
  const spikes = computeDraftSpikeWindows(assignmentsBlue, assignmentsRed);
  bluePhases.early.phaseTotal += spikes.earlySpikeAdvantage.blue;
  redPhases.early.phaseTotal += spikes.earlySpikeAdvantage.red;
  bluePhases.mid.phaseTotal += spikes.midSpikeAdvantage.blue;
  redPhases.mid.phaseTotal += spikes.midSpikeAdvantage.red;
  bluePhases.late.phaseTotal += spikes.lateSpikeAdvantage.blue;
  redPhases.late.phaseTotal += spikes.lateSpikeAdvantage.red;

  // 4.8: avantajul de matchup pe mid/late (notele 3 cresc, notele 2 scad după linie).
  const matchupEdge = computeMatchupPhaseEdge(assignmentsBlue, assignmentsRed, blueRoster, redRoster);
  bluePhases.mid.phaseTotal += matchupEdge.blue.mid * MATCHUP_PHASE_EDGE_FACTOR;
  redPhases.mid.phaseTotal += matchupEdge.red.mid * MATCHUP_PHASE_EDGE_FACTOR;
  bluePhases.late.phaseTotal += matchupEdge.blue.late * MATCHUP_PHASE_EDGE_FACTOR;
  redPhases.late.phaseTotal += matchupEdge.red.late * MATCHUP_PHASE_EDGE_FACTOR;

  const blueEarlyMult = applyPowerSpikes(assignmentsBlue, "early");
  const blueMidMult = applyPowerSpikes(assignmentsBlue, "mid");
  const blueLateMult = applyPowerSpikes(assignmentsBlue, "late");
  const redEarlyMult = applyPowerSpikes(assignmentsRed, "early");
  const redMidMult = applyPowerSpikes(assignmentsRed, "mid");
  const redLateMult = applyPowerSpikes(assignmentsRed, "late");

  // Apply multipliers to phase totals (scaled gently so they don't dominate)
  bluePhases.early.phaseTotal *= (1 + (blueEarlyMult - 1) * 0.4);
  bluePhases.mid.phaseTotal *= (1 + (blueMidMult - 1) * 0.4);
  bluePhases.late.phaseTotal *= (1 + (blueLateMult - 1) * 0.4);
  redPhases.early.phaseTotal *= (1 + (redEarlyMult - 1) * 0.4);
  redPhases.mid.phaseTotal *= (1 + (redMidMult - 1) * 0.4);
  redPhases.late.phaseTotal *= (1 + (redLateMult - 1) * 0.4);

  // Fazele rămân pe 0–10 (ca în computePhaseBreakdown), ca fazele afișate, contribuțiile din „Why it ended”
  // și totalul să plece din aceleași valori.
  for (const phases of [bluePhases, redPhases]) {
    for (const phase of [phases.early, phases.mid, phases.late]) phase.phaseTotal = clamp(phase.phaseTotal, 0, 10);
  }

  // DRAFT_SIM_ALIGNMENT §9 (bug): totalul se calculează DUPĂ toți termenii de fază (snowball, vârfuri de putere,
  // matchup pe mid/late, power spikes). Înainte se calcula înaintea lor, deci câștigătorul îi ignora, deși fazele
  // afișate și „Why it ended” îi conțineau.
  const blueScores = buildTeamPhaseScores({
    draft: blueDraftComposite,
    playerPower: bluePlayerPower,
    assignment: blueAssignment,
    lane: lane.blueScore,
    objectives: blueObjectivesAdj,
    execution: blueExecution,
    clutch: blueClutchAdj,
    late: blueLate,
    rng: blueRng,
    momentum: blueMomentum,
    profile: matchProfile,
    phases: bluePhases,
    sideLaneTerm: blueSideLaneTerm,
    damageTerms: blueDamageTerms,
  });

  const redScores = buildTeamPhaseScores({
    draft: redDraftComposite,
    playerPower: redPlayerPower,
    assignment: redAssignment,
    lane: lane.redScore,
    objectives: redObjectivesAdj,
    execution: redExecution,
    clutch: redClutchAdj,
    late: redLate,
    rng: redRng,
    momentum: redMomentum,
    profile: matchProfile,
    phases: redPhases,
    sideLaneTerm: redSideLaneTerm,
    damageTerms: redDamageTerms,
  });


  // ─── FIX WINNER PROBABILISTIC ─────────────────────────────────────────────
  // In loc de "cel mai mare total castiga mereu", transformam diferenta de
  // scor intr-o probabilitate prin functia sigmoid.
  // La 0 diferenta: 50/50. La diferenta de 2+: ~92% favorit.
  // Astfel, echipe mai slabe pot castiga meciuri strinse — ca in realitate.
  const scoreDiff = blueScores.total - redScores.total;
  // UPGRADE 11: steeper sigmoid — better teams win more reliably (1.4 → 2.2)
  const winProb = 1 / (1 + Math.exp(-scoreDiff * 2.2));
  // Seed include numarul jocului si seriesId pentru a nu fi fix
  const winRoll = seededNoise(`${seedRoot}:winner:outcome`, 1) * 0.5 + 0.5;
  const winnerSide: "blue" | "red" = winRoll < winProb ? "blue" : "red";
  // ──────────────────────────────────────────────────────────────────────────

  // UPGRADE 13: Comeback mechanics — close games can reverse (8-10%)
  let finalWinnerSide = winnerSide;
  const blueMacroAvg = (playerSkill("macro", blueRoster.top ?? null) +
    playerSkill("macro", blueRoster.jungle ?? null) +
    playerSkill("macro", blueRoster.mid ?? null) +
    playerSkill("macro", blueRoster.adc ?? null) +
    playerSkill("macro", blueRoster.support ?? null)) / 5;
  const redMacroAvg = (playerSkill("macro", redRoster.top ?? null) +
    playerSkill("macro", redRoster.jungle ?? null) +
    playerSkill("macro", redRoster.mid ?? null) +
    playerSkill("macro", redRoster.adc ?? null) +
    playerSkill("macro", redRoster.support ?? null)) / 5;

  const shouldReverse = checkComebackReversal({
    currentWinner: winnerSide,
    blueLateScore: bluePhases.late.phaseTotal,
    redLateScore: redPhases.late.phaseTotal,
    blueMacroAvg,
    redMacroAvg,
    scoreDiff,
    seriesId: input.series.seriesId,
    gameNumber: input.game.number,
  });

  if (shouldReverse) {
    finalWinnerSide = winnerSide === "blue" ? "red" : "blue";
  }

  const closeness = round1(1 - clamp(Math.abs(blueScores.total - redScores.total) / 3, 0, 1));
  const flow = determineFlow(
    blueScores.total,
    redScores.total,
    Math.abs(lane.blueScore - lane.redScore),
    volatility,
    bluePhases,
    redPhases
  );



  const ratingMeta = new Map<string, RatingMeta>();
  const playerScores = buildPlayerScores({
    winnerSide: finalWinnerSide,
    blueRoster,
    redRoster,
    assignmentsBlue,
    assignmentsRed,
    blueDraftScore: blueDraftComposite,
    redDraftScore: redDraftComposite,
    lane,
    closeness,
    seriesId: input.series.seriesId,
    gameNumber: input.game.number,
    bo: input.series.bo,
    scoreDiff: blueScores.total - redScores.total,
    blueTeamTotal: blueScores.total,
    redTeamTotal: redScores.total,
    blueTeamSlug: gameTeamSlugs.blueTeamSlug,
    redTeamSlug: gameTeamSlugs.redTeamSlug,
    controlledTeamSlug,
    ratingMeta,
  });

  // GAME_FLOW_CONSISTENCY §1: durata din flow (după câștigător), înaintea kill-urilor, care cresc cu ea.
  const gameMinutes = generateGameLengthMinutes({
    flow,
    matchProfile,
    seriesId: input.series.seriesId,
    gameNumber: input.game.number,
  });
  const gameLength = formatGameLength(gameMinutes);

  // Generate realistic KDAs for each player (din performanceScore, nota de dinainte de KDA)
  generatePlayerKDAs({
    playerScores,
    winnerSide: finalWinnerSide,
    matchProfile,
    flow,
    minutes: gameMinutes,
    seriesId: input.series.seriesId,
    gameNumber: input.game.number,
  });

  // PLAYTEST_1_FIXES §2.3: nota finală (performance + statistica vizibilă), eticheta și MVP-ul, după KDA.
  finalizePlayerRatings(playerScores, finalWinnerSide, ratingMeta);

  // MVP-ul unui game trebuie sa vina intotdeauna din echipa castigatoare.
  // Inainte sortam toti cei 10 jucatori, ceea ce permitea unui jucator din
  // echipa invinsa sa fie trimis catre Series MVP tracking.
  const winningPlayerScores = playerScores.filter(
    (playerScore) => playerScore.side === finalWinnerSide
  );
  const mvp = [...winningPlayerScores].sort((a, b) => b.score - a.score)[0] ?? null;

  // Generate game length
  // GAME_FLOW_CONSISTENCY §3: motivul din flow și din durată.
  const seriesScore = computeSeriesScoreAfterGame(input, finalWinnerSide);
  const reason = buildReason({ winnerSide: finalWinnerSide, blueScores, redScores, flow, minutes: gameMinutes });

  // PLAYTEST_1_FIXES §9: jurnalul de joc (doar afișare: statistici, premii; nu intră înapoi în simulare).
  recordGameLog({
    playerScores,
    blueTeamSlug: gameTeamSlugs.blueTeamSlug,
    redTeamSlug: gameTeamSlugs.redTeamSlug,
    winnerSide: finalWinnerSide,
    mvpPlayerId: mvp?.playerId ?? null,
    seriesId: input.series.seriesId,
    gameNumber: input.game.number,
    competition: input.series.competition,
    stage: input.series.stage,
  });

  updatePlayerHistoryFromResolvedGame({
    winnerSide: finalWinnerSide,
    blueRoster,
    redRoster,
    assignmentsBlue,
    assignmentsRed,
    playerScores: playerScores.map((entry) => ({ playerId: entry.playerId, score: entry.score })),
    gameNumber: input.game.number,
  });

  // DRAFT_THINKING §7.2: statisticile de sezon pe echipă (toate meciurile, user și AI vs AI).
  recordTeamSeasonGames([
    {
      teamSlug: gameTeamSlugs.blueTeamSlug,
      assignments: assignmentsBlue,
      won: finalWinnerSide === "blue",
      compIdentity: blueDraftEval.compIdentity,
    },
    {
      teamSlug: gameTeamSlugs.redTeamSlug,
      assignments: assignmentsRed,
      won: finalWinnerSide === "red",
      compIdentity: redDraftEval.compIdentity,
    },
  ]);

  const winsToClinch = Math.ceil(input.series.bo / 2);
  const seriesComplete =
    seriesScore.blueWins >= winsToClinch || seriesScore.redWins >= winsToClinch;

  // FEEDBACK_FIXES §2: echipa fiecărui jucător și a câștigătorului (side-urile se schimbă între jocuri).
  const sideTeamSlug = (side: Side) => (side === "blue" ? gameTeamSlugs.blueTeamSlug : gameTeamSlugs.redTeamSlug);
  const seriesMvpPlayerId = trackSeriesGame(
    input.series.seriesId,
    {
      mvpPlayerId: mvp?.playerId ?? null,
      playerScores: playerScores.map((p) => ({ playerId: p.playerId, score: p.score, side: p.side, teamSlug: sideTeamSlug(p.side) })),
      winnerSide: finalWinnerSide,
      winnerTeamSlug: sideTeamSlug(finalWinnerSide),
    },
    seriesComplete,
    (playerId) => resolvePlayerTeamSlug(playerId, input.save),
  );

  // ── SPIRIT: accumulate per-game data; flush to engine when series completes
  const controlledSlug = input.save?.controlledTeamSlug ?? "";
  const isControlledInGame =
    controlledSlug !== "" &&
    (gameTeamSlugs.blueTeamSlug === controlledSlug ||
     gameTeamSlugs.redTeamSlug === controlledSlug);

  if (isControlledInGame) {
    const controlledSide: "blue" | "red" =
      gameTeamSlugs.blueTeamSlug === controlledSlug ? "blue" : "red";

    // bansBlue/bansRed may not exist on every game state shape; default safely.
    const gameAny = input.game as unknown as { bansBlue?: string[]; bansRed?: string[] };
    const bans = [
      ...(Array.isArray(gameAny.bansBlue) ? gameAny.bansBlue : []),
      ...(Array.isArray(gameAny.bansRed) ? gameAny.bansRed : []),
    ];

    appendGameToSpiritAccumulator({
      seriesId: input.series.seriesId,
      bo: input.series.bo,
      controlledTeamSlug: controlledSlug,
      controlledRoster: controlledSide === "blue" ? blueRoster : redRoster,
      snapshot: {
        gameNumber: input.game.number,
        winnerSide: finalWinnerSide,
        controlledSide,
        bans,
        botFocus: controlledSide === "blue" ? input.game.botFocusBlue : input.game.botFocusRed,
        playerEntries: playerScores.map((p) => ({
          playerId: p.playerId ?? "",
          score: p.score,
          championId: p.championId ?? null,
          role: p.role,
          side: p.side,
          isGameMvp: mvp?.playerId === p.playerId,
        })),
      },
    });

    if (seriesComplete) {
      flushSeriesToSpiritEngine({
        seriesId: input.series.seriesId,
        seriesMvpPlayerId: seriesMvpPlayerId ?? null,
      });
      // Notify any open Spirit UI to re-read.
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("rift-spirit-updated"));
      }
    }
  }

  return {
    winnerSide: finalWinnerSide,
    blueTeamSlug: input.series.blueTeamSlug,
    redTeamSlug: input.series.redTeamSlug,
    seriesScoreBlue: seriesScore.blueWins,
    seriesScoreRed: seriesScore.redWins,
    blueDraftScore: round1(blueDraftComposite),
    redDraftScore: round1(redDraftComposite),
    bluePlayerPower: round1(bluePlayerPower),
    redPlayerPower: round1(redPlayerPower),
    blueTotal: blueScores.total,
    redTotal: redScores.total,
    bluePhaseScores: blueScores,
    redPhaseScores: redScores,
    closeness,
    volatility,
    flow,
    matchProfile,
    reason,
    lane,
    playerScores,
    mvpPlayerId: mvp?.playerId ?? null,
    seriesMvpPlayerId,
    isSeriesComplete: seriesComplete,
    gameLength,
    outcomeFactors: buildOutcomeFactors(blueScores, redScores, {
      execution: { blue: resourceConflictDetail(assignmentsBlue), red: resourceConflictDetail(assignmentsRed) },
      lowDamage: { blue: lowDamageDetail(blueDamageTerms), red: lowDamageDetail(redDamageTerms) },
    }),
  };
}

/** §6 pas 3: fazele în care echipa a fost sub pragul de damage în simulare („mid game”, „early and mid game”, „every phase”). */
function lowDamageDetail(terms: { early: number; mid: number; late: number }): string | undefined {
  const phases = DAMAGE_PHASES.filter((phase) => terms[phase] < 0);
  if (!phases.length) return undefined;
  return phases.length === 3 ? "every phase" : `${phases.join(" and ")} game`;
}

/** FEEDBACK_FIXES §6.1 — factorii rezultatului: valoarea per echipă și contribuția la diferența de total. */
function buildOutcomeFactors(
  blue: TeamPhaseScores,
  red: TeamPhaseScores,
  details: Partial<Record<OutcomeFactorKey, { blue?: string; red?: string }>> = {},
): OutcomeFactor[] {
  const value = (scores: TeamPhaseScores, key: OutcomeFactorKey): number => {
    switch (key) {
      case "players": return scores.playerPower;
      case "mastery": return scores.assignment;
      case "momentum": return scores.momentum ?? 0;
      case "variance": return scores.rng ?? 0;
      case "early": return scores.phases.early.phaseTotal;
      case "mid": return scores.phases.mid.phaseTotal;
      case "lateFights": return scores.phases.late.phaseTotal;
      case "sideLane": return scores.sideLane ?? 0;
      case "lowDamage": return scores.damageTerms ? scores.damageTerms.early + scores.damageTerms.mid + scores.damageTerms.late : 0;
      default: return scores[key];
    }
  };
  const keys = Object.keys(blue.contributions ?? {}) as OutcomeFactorKey[];
  return keys.map((key) => ({
    key,
    blue: round1(value(blue, key)),
    red: round1(value(red, key)),
    edgeBlue: Math.round(((blue.contributions?.[key] ?? 0) - (red.contributions?.[key] ?? 0)) * 1000) / 1000,
    ...(details[key]?.blue || details[key]?.red ? { detail: { blue: details[key]!.blue, red: details[key]!.red } } : {}),
  }));
}