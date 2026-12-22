// ═══════════════════════════════════════════════════════════════════════════
// Player Spirit Engine
//
// Pure logic layer.  Given a completed-series context, computes per-player
// spirit deltas and updated streak state.  Does NOT perform I/O — the caller
// (accumulator → applySpiritDeltas) is responsible for persistence.
//
// FILE: app/draft-engine/playerSpiritEngine.ts
// ═══════════════════════════════════════════════════════════════════════════

import type { Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import { championsById } from "@/app/data/champions";
import { getActiveTrait, getLowResourceTrait, getTrait, hasTrait } from "@/app/utils/playerTraitUtils";
import { getResourceDemand } from "./championResource";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";
import { setupLevel, teamSetupFor } from "./traitEffects";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import { calculateOverall } from "@/app/utils/playerUtils";
import {
  SPIRIT_INITIAL_VALUE,
  SPIRIT_MIN,
  SPIRIT_MAX,
  emptySpiritStatus,
  getFatigueLevel,
} from "./playerSpiritStorage";
import { getInternationalIdFromSeriesId } from "./seriesMeta";
import type {
  SpiritEvent,
  SpiritReason,
  PlayerStreaks,
  PlayerSpiritStatus,
} from "@/app/types/spirit";
import { getTeams } from "@/app/data/teamRegistry";
import { isImportForRegion, isLeagueRegion } from "@/app/data/regions";
import type { ChampionMasteryGrade } from "@/app/types/championMastery";
import type { SeriesBestOf } from "./draftTypes";

// ─── Tunables (collected here for easy iteration) ───────────────────────────
//
// REBALANCE NOTES:
// • Positive deltas reduced — winning shouldn't trivially pin you at 100.
// • Negative deltas amplified — losses + slumps should hurt more.
// • Series result is the bedrock; everything else is modulation.
//
// ────────────────────────────────────────────────────────────────────────────

const DELTA_SERIES_WIN          = +3;
const DELTA_SWEEP_WIN           = +5;   // replaces series_win, not additive
// SPIRIT_VOLATILITY §1: în locul notelor absolute (high_score +3 / low_score −5), nota față de așteptarea jucătorului.
const DELTA_ABOVE_EXPECTATIONS        = +2;
const DELTA_ABOVE_EXPECTATIONS_ROLE   = +3;   // jucătorii cu OVR < ROLE_PLAYER_OVR
const DELTA_BELOW_EXPECTATIONS        = -3;
const DELTA_BELOW_EXPECTATIONS_STAR   = -4;   // starii (OVR ≥ STAR_OVR)
const STAR_OVR = 85;
const ROLE_PLAYER_OVR = 75;
const DELTA_GAME_MVP           = +1;   // per occurrence
const DELTA_SERIES_MVP          = +4;
const DELTA_COMFORT_PICKS       = +2;   // 2+ games on SS/S/A
const DELTA_OFF_COMFORT         = -5;   // 2+ games on C/D in this series
const DELTA_OFF_COMFORT_STREAK  = -8;   // 3 consecutive games on C/D cross-series
const DELTA_RESILIENCE_WIN      = +2;   // win on a C/D champion
const DELTA_POOL_PRESSURE_SOFT  = -3;   // ≤ 2 A+ champions available after bans
const DELTA_POOL_PRESSURE_HARD  = -5;   // 0 A+ champions available after bans
const DELTA_LEADERSHIP_BOOST    = +2;
const DELTA_LEADERSHIP_DRAIN    = -2;
const DELTA_WIN_STREAK_3        = +5;
const DELTA_LOSS_STREAK_3       = -5;

// New deltas for added mechanics:
const DELTA_UNDERPERFORM_SIGNATURE = -2;  // ≥1 game with score ≤4.5 on SS/S/A champ
const DELTA_OVERPERFORM_OFF_COMFORT = +2; // ≥1 game with score ≥ HIGH_SCORE_THRESHOLD on C/D champ
const DELTA_CLOSE_LOSS_CUSHION = +2;      // applied on close losses (1-2 in Bo3, 2-3 in Bo5)
const DELTA_CARRIED_ALONE_LOST = -3;      // personal ≥ CARRIED_ALONE_PERSONAL_THRESHOLD avg in loss, teammates ≤ CARRIED_ALONE_TEAMMATES_THRESHOLD
const DELTA_MVP_LOSS_CUSHION   = +3;      // Series MVP in a lost series — soften the loss
// PLAYER_TRAITS §5.2 — trait-urile de resurse (resourceDemand pe campion și rol; cu 3 peste tot nu se activează)
const DELTA_STARVED            = -4;      // resource_hog, ≥ 2 jocuri pe cerere ≤ 2
const DELTA_STARVED_STRONG     = -6;      // idem, intensity 2
const DELTA_PLAYSTYLE_FULFILLED = +2;     // serie câștigată: hog ≥ 2 jocuri pe cerere ≥ 4 / weakside ≥ 2 pe cerere ≤ 2
const DELTA_EGO_CLASH          = -3;      // serie pierdută, ≥ 2 hogs din roster cu ≥ 2 jocuri fiecare pe cerere ≥ 4
const TRAIT_GAMES_NEEDED       = 2;
// PLAYER_TRAITS §7.4 — Draft & Series
const DELTA_LEFT_ALONE         = -3;      // needs_setup, ≥ 2 jocuri cu setup ≤ setupLow
const DELTA_WELL_SET_UP        = +2;      // needs_setup, ≥ 2 jocuri cu setup ≥ setupHigh, serie câștigată
const DELTA_FIGURED_THEM_OUT   = +3;      // series_adapter, serie câștigată după game 1 pierdut
const DELTA_RAN_OUT_OF_STEAM   = -3;      // fast_starter, serie pierdută după game 1 câștigat
// PLAYER_TRAITS §8.3 — Macro
const TRUSTED_FOLLOWER_SCALE   = 1.5;     // follower: leadership_boost × atât
const DELTA_SHOTCALL_IGNORED   = -3;      // shotcaller, serie pierdută, comunicarea medie a echipei < SHOTCALL_IGNORED_COMM
const SHOTCALL_IGNORED_COMM    = 45;
const DELTA_WELL_SUPPORTED     = +2;      // resource_hog de pe partea junglerului, serie câștigată
const DELTA_NEGLECTED          = -2;      // resource_hog de pe partea opusă junglerului, serie pierdută
// SPIRIT_VOLATILITY §2–§4
const DELTA_COMFORT_ZONE       = -2;      // Spirit 80–89 la începutul seriei, nimic personal pozitiv
const DELTA_COMFORT_ZONE_HIGH  = -3;      // Spirit 90+
const COMFORT_ZONE_SPIRIT      = 80;
const COMFORT_ZONE_SPIRIT_HIGH = 90;
const DELTA_WON_TITLE          = +6;      // finală câștigată, toată echipa
const DELTA_LOST_FINAL         = -4;      // finală pierdută, toată echipa
const DELTA_TIRED              = -1;      // oboseala High la începutul seriei
// SPIRIT_VOLATILITY §5
const DELTA_SLUMP              = -15;     // × multiplicatorul de personalitate, între SLUMP_MIN și SLUMP_MAX; fără plafon
const SLUMP_DELTA_MIN          = -20;
const SLUMP_DELTA_MAX          = -12;
const DELTA_STILL_STRUGGLING   = -2;      // fiecare serie din slump
const DELTA_BACK_ON_TRACK      = +3;      // la sfârșitul slump-ului
const SLUMP_SERIES_MIN         = 3;
const SLUMP_SERIES_MAX         = 5;
const DELTA_HOMESICK           = -4;
const DELTA_CRITICIZED         = -3;
const DELTA_TEAM_TENSION       = -3;
const DELTA_FAN_SUPPORT        = +3;
const DELTA_MILESTONE          = +3;
const HOMESICK_SERIES_IN_ROW   = 6;
const MILESTONE_GAMES          = 100;
// SPIRIT_VOLATILITY §7 — discuția
const DELTA_TALK_SLUMP         = +4;      // în slump, plus seriile rămase − TALK_SLUMP_SERIES
const TALK_SLUMP_SERIES        = 2;
const DELTA_TALK_LOW           = +5;      // Spirit < TALK_LOW_SPIRIT
const DELTA_TALK               = +2;
const TALK_LOW_SPIRIT          = 60;
const DELTA_TALK_BAD           = -2;      // volatility ≥ TALK_RISK_VOLATILITY, cu șansa TALK_RISK_CHANCE
const TALK_RISK_VOLATILITY     = 70;
const TALK_RISK_CHANCE         = 0.15;

// SPIRIT_VOLATILITY §1: pragurile sunt relative la nota așteptată a fiecărui jucător (rol + OVR, config
// spirit.expectedScore): „sus” = expected + marjă, „jos” = expected − marjă (înainte: 7,7 / 5,3 absolut, PLAYTEST_1 §2.5).
const EXPECTATION_GAMES_NEEDED = 2;
// carried_alone: el cel puțin la nivelul lui (înainte: media ≥ 5,4), coechipierii în medie sub așteptări cu cel puțin
// marja (înainte: media ≥ 4,4 absolut).
const CARRIED_ALONE_PERSONAL_GAP = 0;

const COMFORT_GAMES_NEEDED = 2;       // games on SS/S/A or C/D within a series
const OFF_COMFORT_STREAK_LIMIT = 3;   // consecutive C/D games (cross-series)
const POOL_PRESSURE_A_PLUS_HARD_THRESHOLD = 0;   // 0 A+ → hard penalty

const LEADERSHIP_BOOST_SPIRIT_FLOOR  = 65;
const LEADERSHIP_DRAIN_SPIRIT_CEIL   = 45;
const LEADERSHIP_CYCLE_INTERVAL      = 2;   // every 2 controlled-team series
// TODO(calendar-feature): switch to per-week cycle when calendar is added

const STREAK_LIMIT = 3;

// ─── Hidden-trait modulation ────────────────────────────────────────────────
//
// SPIRIT_VOLATILITY §6: continuu pentru toți (înainte: doar composure ≥ 80 × 0,8 și volatility ≥ 80 × 1,3):
//   multiplier = clamp(1 + 0,6 × (volatility − 50) / 100 − 0,4 × (composure − 50) / 100, 0,7, 1,4)

const VOLATILITY_WEIGHT = 0.6;
const COMPOSURE_WEIGHT = 0.4;
const PERSONALITY_MULTIPLIER_MIN = 0.7;
const PERSONALITY_MULTIPLIER_MAX = 1.4;

// ─── Asymmetric per-series cap ──────────────────────────────────────────────
//
// Diminishing returns at high spirit; cushioned floor at low spirit.
// Goal: hard to STAY at 100, hard to STAY at 10.  Recovery from low is
// possible but slow; collapse from high is fast and dramatic.
//
// Spirit range  | Positive cap | Negative cap
// ──────────────┼──────────────┼──────────────
// 90–100        | +5           | -15
// 80–89         | +8           | -15
// 65–79         | +12          | -15
// 50–64         | +15          | -12
// 35–49         | +15          | -10
// 10–34         | +15          |  -8
// ────────────────────────────────────────────────────────────────────────────

type CapBand = { min: number; max: number; positive: number; negative: number };

const CAP_BANDS: CapBand[] = [
  { min: 90, max: 100, positive: +5,  negative: -15 },
  { min: 80, max:  89, positive: +8,  negative: -15 },
  { min: 65, max:  79, positive: +12, negative: -15 },
  { min: 50, max:  64, positive: +15, negative: -12 },
  { min: 35, max:  49, positive: +15, negative: -10 },
  { min: 10, max:  34, positive: +15, negative:  -8 },
];

// ─── Mastery grade helpers ──────────────────────────────────────────────────

const COMFORT_GRADES: ChampionMasteryGrade[] = ["SS", "S", "A"];
const OFF_COMFORT_GRADES: ChampionMasteryGrade[] = ["C", "D"];
const A_PLUS_GRADES: ChampionMasteryGrade[] = ["SS", "S", "A"];

function isComfortGrade(grade: ChampionMasteryGrade): boolean {
  return COMFORT_GRADES.includes(grade);
}
function isOffComfortGrade(grade: ChampionMasteryGrade): boolean {
  return OFF_COMFORT_GRADES.includes(grade);
}
function isAPlus(grade: ChampionMasteryGrade): boolean {
  return A_PLUS_GRADES.includes(grade);
}

// ─── Engine input types ─────────────────────────────────────────────────────

export type SpiritGameSnapshot = {
  gameNumber: number;
  winnerSide: "blue" | "red";
  controlledSide: "blue" | "red";
  /** Bans across both sides — needed for pool pressure check. */
  bans: string[];
  /** PLAYTEST_1_FIXES §4.3 — botFocus-ul echipei controlate din draft (lipsește în jocurile salvate înainte). */
  botFocus?: "bot" | "neutral" | "elsewhere";
  /** Per-player score result for this game. */
  playerEntries: Array<{
    playerId: string;
    score: number;
    championId: string | null;
    role: Role;
    side: "blue" | "red";
    isGameMvp: boolean;
  }>;
};

export type SpiritSeriesContext = {
  seriesId: string;
  controlledTeamSlug: string;
  controlledRoster: Partial<Record<Role, string>>;
  playersById: Map<string, Player>;
  bo: SeriesBestOf;
  games: SpiritGameSnapshot[];
  seriesMvpPlayerId: string | null;
  /** From storage — current spirits per controlled-team player. */
  currentSpirits: Record<string, number>;
  /** From storage — current streak state per controlled-team player. */
  currentStreaks: Record<string, PlayerStreaks>;
  /** From storage — increments by 1 each time controlled team plays a series. */
  leadershipCycleCounter: number;
  /** SPIRIT_VOLATILITY §4 — oboseala fiecărui jucător la începutul seriei (lipsă = 0). */
  currentLoad?: Record<string, number>;
  /** SPIRIT_VOLATILITY §5 — starea personală (slump, contoare) la începutul seriei. */
  currentStatus?: Record<string, PlayerSpiritStatus>;
  /** Numărul absolut al split-ului (cooldown-ul slump-ului). */
  splitNumber?: number;
};

export type SpiritDeltaResult = {
  playerId: string;
  events: SpiritEvent[];
  totalDelta: number;
  newValue: number;
  newStreaks: PlayerStreaks;
  /** Oboseala după serie; lipsește dacă jucătorul n-a jucat seria. */
  newLoad?: number;
  /** SPIRIT_VOLATILITY §5 — starea personală după serie. */
  newStatus: PlayerSpiritStatus;
  /** A început un slump în seria asta (dialogul de după serie). */
  slumpStarted: boolean;
};

// ─── Helpers ────────────────────────────────────────────────────────────────

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function emptyStreaks(): PlayerStreaks {
  return { offComfortGames: 0, seriesWins: 0, seriesLosses: 0 };
}

function buildEvent(
  playerId: string,
  delta: number,
  reason: SpiritReason,
  details: string,
  seriesId: string,
): SpiritEvent {
  return {
    timestamp: Date.now(),
    playerId,
    delta,
    newValue: 0,           // filled in after cap & cumulation
    reason,
    seriesId,
    details,
  };
}

// ─── Per-controlled-player computation ──────────────────────────────────────

/** SPIRIT_VOLATILITY §1: nota medie a jucătorilor cu același OVR pe același rol (config spirit.expectedScore). */
export function expectedScore(player: Player, role: Role): number {
  const config = DRAFT_THINKING_CONFIG.spirit.expectedScore;
  const line = config.byRole[role];
  return line.a + line.b * (calculateOverall(player.stats) - config.median);
}

type PlayerGameRow = {
  gameNumber: number;
  score: number;
  /** Nota față de așteptarea jucătorului pe rolul jucat (score − expected). */
  gap: number;
  championId: string | null;
  role: Role;
  grade: ChampionMasteryGrade;
  isWinner: boolean;
  isGameMvp: boolean;
};

function buildPlayerGameRows(
  ctx: SpiritSeriesContext,
  playerId: string,
  player: Player,
): PlayerGameRow[] {
  const rows: PlayerGameRow[] = [];

  for (const game of ctx.games) {
    // Find the entry for this player in this game.  Players who didn't play
    // that game (e.g. role-swap or substitution paths) get skipped.
    const entry = game.playerEntries.find((e) => e.playerId === playerId);
    if (!entry || !entry.championId) continue;

    rows.push({
      gameNumber: game.gameNumber,
      score: entry.score,
      gap: entry.score - expectedScore(player, entry.role),
      championId: entry.championId,
      role: entry.role,
      grade: getChampionGrade(player, entry.championId),
      isWinner: entry.side === game.winnerSide,
      isGameMvp: entry.isGameMvp,
    });
  }

  return rows.sort((a, b) => a.gameNumber - b.gameNumber);
}

// ─── Trigger: series win/loss ───────────────────────────────────────────────

function applySeriesResult(
  events: SpiritEvent[],
  playerId: string,
  rows: PlayerGameRow[],
  seriesId: string,
  bo: SeriesBestOf,
): { wins: number; losses: number; isSweep: boolean; isWin: boolean; isLoss: boolean; isCloseLoss: boolean } {
  const wins = rows.filter((r) => r.isWinner).length;
  const losses = rows.filter((r) => !r.isWinner).length;
  const winsToClinch = Math.ceil(bo / 2);

  // Did THIS player's team win the series?  If the player played all decisive
  // games, wins >= winsToClinch implies a series win for them.
  const isWin = wins >= winsToClinch;
  const isLoss = losses >= winsToClinch;
  // INTERNATIONALS §2: un Bo1 (Swiss) e o victorie / înfrângere simplă: nici „sweep”, nici „close loss”.
  const isSweep =
    bo > 1 &&
    ((isWin && losses === 0 && wins === winsToClinch) ||
      (isLoss && wins === 0 && losses === winsToClinch));
  // "Close loss" = lost by exactly 1 game (Bo3 1-2, Bo5 2-3) — fought hard,
  // shouldn't sting as much as a sweep.  Cushion event added below.
  const isCloseLoss = bo > 1 && isLoss && !isSweep && (winsToClinch - wins) === 1;

  if (isWin && isSweep) {
    events.push(buildEvent(playerId, DELTA_SWEEP_WIN, "sweep_win", `Series sweep ${wins}-0`, seriesId));
  } else if (isWin) {
    events.push(buildEvent(playerId, DELTA_SERIES_WIN, "series_win", `Won series ${wins}-${losses}`, seriesId));
  } else if (isLoss && isSweep) {
    events.push(buildEvent(playerId, DRAFT_THINKING_CONFIG.spirit.loss.sweep, "sweep_loss", `Series sweep loss 0-${losses}`, seriesId));
  } else if (isLoss) {
    events.push(buildEvent(playerId, DRAFT_THINKING_CONFIG.spirit.loss.series, "series_loss", `Lost series ${wins}-${losses}`, seriesId));
  }

  // Close-loss cushion — softens the sting of fighting through to the final game.
  if (isCloseLoss) {
    events.push(buildEvent(
      playerId, DELTA_CLOSE_LOSS_CUSHION, "close_loss_cushion",
      "Fought hard through every game",
      seriesId,
    ));
  }

  return { wins, losses, isSweep, isWin, isLoss, isCloseLoss };
}

// ─── Trigger: nota față de așteptări (SPIRIT_VOLATILITY §1) ─────────────────

const margin = () => DRAFT_THINKING_CONFIG.spirit.expectationMargin;
const isAbove = (row: PlayerGameRow) => row.gap >= margin();
const isBelow = (row: PlayerGameRow) => row.gap <= -margin();

/**
 * Peste / sub așteptări în ≥ 2 jocuri. Un star mediocru într-o victorie e sub presiune (−4); un jucător de rol care
 * joacă peste nivelul lui e mulțumit (+3). Întoarce dacă a fost peste așteptări (pentru comfort_zone, §2).
 */
function applyExpectationTriggers(
  events: SpiritEvent[],
  playerId: string,
  player: Player,
  rows: PlayerGameRow[],
  seriesId: string,
): { above: boolean; below: boolean } {
  const ovr = calculateOverall(player.stats);
  const above = rows.filter(isAbove).length >= EXPECTATION_GAMES_NEEDED;
  const below = rows.filter(isBelow).length >= EXPECTATION_GAMES_NEEDED;
  if (above) {
    events.push(buildEvent(
      playerId, ovr < ROLE_PLAYER_OVR ? DELTA_ABOVE_EXPECTATIONS_ROLE : DELTA_ABOVE_EXPECTATIONS, "above_expectations",
      "Playing above expectations",
      seriesId,
    ));
  }
  if (below) {
    events.push(buildEvent(
      playerId, ovr >= STAR_OVR ? DELTA_BELOW_EXPECTATIONS_STAR : DELTA_BELOW_EXPECTATIONS, "below_expectations",
      "Under pressure: not playing to their level",
      seriesId,
    ));
  }
  return { above, below };
}

// ─── Trigger: MVPs ──────────────────────────────────────────────────────────

function applyMvpTriggers(
  events: SpiritEvent[],
  playerId: string,
  rows: PlayerGameRow[],
  seriesMvpId: string | null,
  seriesId: string,
  isLoss: boolean,
): void {
  const gameMvpCount = rows.filter((r) => r.isGameMvp).length;
  if (gameMvpCount > 0) {
    events.push(buildEvent(
      playerId, DELTA_GAME_MVP * gameMvpCount, "game_mvp",
      gameMvpCount === 1 ? "Game MVP" : `Game MVP x${gameMvpCount}`,
      seriesId,
    ));
  }
  if (seriesMvpId === playerId) {
    events.push(buildEvent(playerId, DELTA_SERIES_MVP, "series_mvp", "Series MVP", seriesId));
    // Series MVP in a lost series — soften the loss penalty.  Player performed,
    // team failed around them; psychological hit shouldn't be net-negative.
    if (isLoss) {
      events.push(buildEvent(
        playerId, DELTA_MVP_LOSS_CUSHION, "mvp_loss_cushion",
        "Carried the series despite the loss",
        seriesId,
      ));
    }
  }
}

// ─── Trigger: champion comfort/discomfort (in-series) ───────────────────────

function applyComfortTriggers(
  events: SpiritEvent[],
  playerId: string,
  rows: PlayerGameRow[],
  seriesId: string,
): void {
  const comfortCount    = rows.filter((r) => isComfortGrade(r.grade)).length;
  const offComfortCount = rows.filter((r) => isOffComfortGrade(r.grade)).length;

  if (comfortCount >= COMFORT_GAMES_NEEDED) {
    events.push(buildEvent(
      playerId, DELTA_COMFORT_PICKS, "comfort_picks",
      `${comfortCount} games on signature picks`,
      seriesId,
    ));
  }
  if (offComfortCount >= COMFORT_GAMES_NEEDED) {
    events.push(buildEvent(
      playerId, DELTA_OFF_COMFORT, "off_comfort",
      `${offComfortCount} games on off-comfort picks`,
      seriesId,
    ));
  }

  // Resilience win — won at least once on a C/D champion.
  const resilienceWins = rows.filter((r) => isOffComfortGrade(r.grade) && r.isWinner).length;
  if (resilienceWins > 0) {
    events.push(buildEvent(
      playerId, DELTA_RESILIENCE_WIN, "resilience_win",
      resilienceWins === 1
        ? "Won on an off-comfort champion"
        : `Won on ${resilienceWins} off-comfort champions`,
      seriesId,
    ));
  }

  // Underperformance on signature — sub așteptări (§1) on SS/S/A champion hits harder
  // because the player expected to dominate on their best champ.
  const underperformSignature = rows.filter(
    (r) => isComfortGrade(r.grade) && isBelow(r),
  ).length;
  if (underperformSignature > 0) {
    events.push(buildEvent(
      playerId, DELTA_UNDERPERFORM_SIGNATURE, "underperform_signature",
      underperformSignature === 1
        ? "Slumped on a signature pick"
        : `Slumped on ${underperformSignature} signature picks`,
      seriesId,
    ));
  }

  // Overperformance on off-comfort — peste așteptări (§1) pe un campion C/D: the player exceeded expectations
  // on a stretch champion.
  const overperformOffComfort = rows.filter(
    (r) => isOffComfortGrade(r.grade) && isAbove(r),
  ).length;
  if (overperformOffComfort > 0) {
    events.push(buildEvent(
      playerId, DELTA_OVERPERFORM_OFF_COMFORT, "overperform_off_comfort",
      overperformOffComfort === 1
        ? "Excelled on an off-comfort champion"
        : `Excelled on ${overperformOffComfort} off-comfort champions`,
      seriesId,
    ));
  }
}

// ─── Trigger: trait-urile de resurse (PLAYER_TRAITS §5.2) ───────────────────

const RESOURCE = DRAFT_THINKING_CONFIG.attributes;
const demandOf = (row: PlayerGameRow) => (row.championId ? getResourceDemand(row.championId, row.role) : 3);
const carryGames = (rows: PlayerGameRow[]) => rows.filter((row) => demandOf(row) >= RESOURCE.highDemandMin);
const weaksideGames = (rows: PlayerGameRow[]) => rows.filter((row) => demandOf(row) <= RESOURCE.weaksideMax);
/**
 * §4.3: în jocul rândului, echipa nu a jucat pentru bot — aceeași regulă ca în draft (botFocus ≠ "bot"). Fallback pentru
 * jocurile salvate fără botFocus: un coechipier de pe top / jungle / mid a jucat un campion cu cerere ≥ highDemandMin.
 */
function resourcesWentElsewhere(ctx: SpiritSeriesContext, row: PlayerGameRow): boolean {
  const game = ctx.games.find((entry) => entry.gameNumber === row.gameNumber);
  if (game?.botFocus) return game.botFocus !== "bot";
  const own = game?.playerEntries.find((entry) => entry.role === row.role && entry.championId === row.championId);
  if (!game || !own) return true;
  return game.playerEntries.some(
    (entry) => entry.side === own.side && (entry.role === "top" || entry.role === "jungle" || entry.role === "mid") &&
      Boolean(entry.championId) && getResourceDemand(entry.championId!, entry.role) >= RESOURCE.highDemandMin,
  );
}

const championNames = (rows: PlayerGameRow[]) => {
  const names = [...new Set(rows.map((row) => championsById[row.championId ?? ""]?.name ?? row.championId ?? "?"))];
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
};

/**
 * resource_hog înfometat (≥ 2 jocuri pe cerere mică), stilul împlinit într-o serie câștigată și „ego clash” într-o
 * serie pierdută cu ≥ 2 hogs pe carry-uri. Înainte de multiplicatorul de composure / volatility.
 */
function applyTraitTriggers(
  events: SpiritEvent[],
  playerId: string,
  player: Player,
  rows: PlayerGameRow[],
  ctx: SpiritSeriesContext,
  isWin: boolean,
  isLoss: boolean,
): void {
  const hog = getTrait(player, "resource_hog");
  const weakside = getLowResourceTrait(player); // weakside_ready sau enabler
  const starvedRows = weaksideGames(rows);
  const carryRows = carryGames(rows);
  // PLAYTEST_1_FIXES §4.3: un hog de pe bot nu e „starved” în jocurile în care echipa a jucat pentru bot (botFocus din draft).
  const hogStarvedRows = starvedRows.filter((row) => (row.role !== "adc" && row.role !== "support") || resourcesWentElsewhere(ctx, row));

  if (hog && hogStarvedRows.length >= TRAIT_GAMES_NEEDED) {
    events.push(buildEvent(
      playerId, hog.intensity === 2 ? DELTA_STARVED_STRONG : DELTA_STARVED, "starved_of_resources",
      `Played ${championNames(hogStarvedRows)}: starved of resources`,
      ctx.seriesId,
    ));
  }
  if (isWin && ((hog && carryRows.length >= TRAIT_GAMES_NEEDED) || (weakside && starvedRows.length >= TRAIT_GAMES_NEEDED))) {
    events.push(buildEvent(
      playerId, DELTA_PLAYSTYLE_FULFILLED, "playstyle_fulfilled",
      hog ? "Won on carries: playstyle fulfilled" : weakside?.id === "enabler" ? "Won enabling the team: playstyle fulfilled" : "Won on weakside picks: playstyle fulfilled",
      ctx.seriesId,
    ));
  }
  if (isLoss && hog && carryRows.length >= TRAIT_GAMES_NEEDED) {
    const rivals: string[] = [];
    for (const role of ["top", "jungle", "mid", "adc", "support"] as Role[]) {
      const otherId = ctx.controlledRoster[role];
      const other = otherId && otherId !== playerId ? ctx.playersById.get(otherId) : undefined;
      if (!other || !hasTrait(other, "resource_hog")) continue;
      if (carryGames(buildPlayerGameRows(ctx, other.id, other)).length >= TRAIT_GAMES_NEEDED) rivals.push(other.name);
    }
    if (rivals.length) {
      events.push(buildEvent(
        playerId, DELTA_EGO_CLASH, "ego_clash",
        `Lost fighting ${rivals.join(" and ")} for resources`,
        ctx.seriesId,
      ));
    }
  }
}

/** PLAYER_TRAITS §7.4 — needs_setup (setup-ul celorlalți 4 pe joc) și evoluția în serie. */
function applyDraftTraitTriggers(
  events: SpiritEvent[],
  playerId: string,
  player: Player,
  rows: PlayerGameRow[],
  ctx: SpiritSeriesContext,
  isWin: boolean,
  isLoss: boolean,
): void {
  if (getActiveTrait(player, "needs_setup")) {
    const setups = rows.map((row) => {
      const snapshot = ctx.games.find((game) => game.gameNumber === row.gameNumber);
      const side = snapshot?.playerEntries.find((entry) => entry.playerId === playerId)?.side;
      const picks = (snapshot?.playerEntries ?? []).filter((entry) => entry.side === side).map((entry) => entry.championId);
      return setupLevel(teamSetupFor(picks, row.championId));
    });
    if (setups.filter((level) => level === "low").length >= TRAIT_GAMES_NEEDED) {
      events.push(buildEvent(playerId, DELTA_LEFT_ALONE, "left_alone", "Left without engage or peel around him", ctx.seriesId));
    } else if (isWin && setups.filter((level) => level === "high").length >= TRAIT_GAMES_NEEDED) {
      events.push(buildEvent(playerId, DELTA_WELL_SET_UP, "well_set_up", "The team set up for him and won", ctx.seriesId));
    }
  }
  const first = rows.find((row) => row.gameNumber === 1);
  if (first && isWin && !first.isWinner && getActiveTrait(player, "series_adapter")) {
    events.push(buildEvent(playerId, DELTA_FIGURED_THEM_OUT, "figured_them_out", "Lost game 1, figured them out and won the series", ctx.seriesId));
  }
  if (first && isLoss && first.isWinner && getActiveTrait(player, "fast_starter")) {
    events.push(buildEvent(playerId, DELTA_RAN_OUT_OF_STEAM, "ran_out_of_steam", "Won game 1, then they adjusted to him", ctx.seriesId));
  }
}

/**
 * PLAYER_TRAITS §8.3 — Macro: shotcall_ignored (shotcaller, serie pierdută, comunicarea medie a echipei < 45) și
 * well_supported / neglected (resource_hog de pe partea pe care joacă / nu joacă junglerul echipei).
 */
function applyMacroTraitTriggers(
  events: SpiritEvent[],
  playerId: string,
  player: Player,
  ctx: SpiritSeriesContext,
  isWin: boolean,
  isLoss: boolean,
): void {
  const roster = (["top", "jungle", "mid", "adc", "support"] as Role[])
    .map((role) => ({ role, player: ctx.controlledRoster[role] ? ctx.playersById.get(ctx.controlledRoster[role]!) : undefined }));
  if (isLoss && getActiveTrait(player, "shotcaller")) {
    const members = roster.filter((entry) => entry.player);
    const comm = members.reduce((sum, entry) => sum + (entry.player!.advancedProfile?.hiddenTraits?.communication ?? 50), 0) / Math.max(1, members.length);
    if (comm < SHOTCALL_IGNORED_COMM) {
      events.push(buildEvent(playerId, DELTA_SHOTCALL_IGNORED, "shotcall_ignored", "Lost the series: the team didn't follow his calls", ctx.seriesId));
    }
  }
  const role = roster.find((entry) => entry.player?.id === playerId)?.role;
  const jungler = roster.find((entry) => entry.role === "jungle")?.player;
  const side = getActiveTrait(jungler, "topside_jungler") ? "top" : getActiveTrait(jungler, "botside_jungler") ? "bot" : null;
  if (!side || !role || role === "jungle" || role === "support" || !getActiveTrait(player, "resource_hog")) return;
  const ownSide = role === "adc" ? "bot" : "top";
  if (isWin && ownSide === side) {
    events.push(buildEvent(playerId, DELTA_WELL_SUPPORTED, "well_supported", `${jungler!.name} played for his lane and they won`, ctx.seriesId));
  } else if (isLoss && ownSide !== side) {
    events.push(buildEvent(playerId, DELTA_NEGLECTED, "neglected", `${jungler!.name} played the other side of the map`, ctx.seriesId));
  }
}

/** signature_player: pool_pressure și off_comfort × signatureSpiritScale (înainte de composure / volatility). */
function applySignatureScaling(events: SpiritEvent[], player: Player): void {
  if (!getActiveTrait(player, "signature_player")) return;
  for (const event of events) {
    if (event.reason === "pool_pressure" || event.reason === "off_comfort") {
      event.delta = Math.round(event.delta * DRAFT_THINKING_CONFIG.traits.signatureSpiritScale);
    }
  }
}

// ─── Trigger: cross-series off-comfort streak ───────────────────────────────

function updateOffComfortStreakAndApply(
  events: SpiritEvent[],
  playerId: string,
  rows: PlayerGameRow[],
  prevStreak: number,
  seriesId: string,
): number {
  // Walk games in order: each off-comfort game increments, others reset.
  let streak = prevStreak;
  let triggeredAt = -1;

  for (const row of rows) {
    if (isOffComfortGrade(row.grade)) {
      streak += 1;
      // Trigger fires the first time we hit the limit *during this series*.
      if (streak >= OFF_COMFORT_STREAK_LIMIT && triggeredAt < 0) {
        triggeredAt = row.gameNumber;
      }
    } else {
      streak = 0;
    }
  }

  if (triggeredAt >= 0) {
    events.push(buildEvent(
      playerId, DELTA_OFF_COMFORT_STREAK, "off_comfort_streak",
      `${OFF_COMFORT_STREAK_LIMIT} consecutive off-comfort games`,
      seriesId,
    ));
  }

  return streak;
}

// ─── Trigger: pool pressure (post-ban A+ availability) ──────────────────────

function applyPoolPressureTrigger(
  events: SpiritEvent[],
  playerId: string,
  player: Player,
  rows: PlayerGameRow[],
  ctx: SpiritSeriesContext,
): void {
  // SPIRIT_VOLATILITY (decizia după prima calibrare): presiunea contează doar dacă s-a simțit. Jucătorul a jucat un
  // campion C/D într-un joc în care avea ≤ 2 campioni A+ disponibili (nebanați în jocul acela și neconsumați de
  // fearless în jocurile de dinainte). Înainte: A+ rămași după TOATE ban-urile seriei, la ~73% dintre jucători.
  const pool = new Set<string>([
    ...player.bestChampions,
    ...(player.comfortChampions ?? []),
    ...(player.championPool ?? []),
  ]);
  const aPlusPool = [...pool].filter((championId) => isAPlus(getChampionGrade(player, championId)));
  const consumed = new Set<string>();
  let fewest: number | null = null;

  for (const game of [...ctx.games].sort((a, b) => a.gameNumber - b.gameNumber)) {
    const row = rows.find((entry) => entry.gameNumber === game.gameNumber);
    if (row && isOffComfortGrade(row.grade)) {
      const banned = new Set(game.bans);
      const available = aPlusPool.filter((championId) => !banned.has(championId) && !consumed.has(championId)).length;
      if (available <= DRAFT_THINKING_CONFIG.spirit.poolPressureMaxAPlus) fewest = Math.min(fewest ?? available, available);
    }
    for (const entry of game.playerEntries) if (entry.championId) consumed.add(entry.championId);
  }

  if (fewest === null) return;
  if (fewest <= POOL_PRESSURE_A_PLUS_HARD_THRESHOLD) {
    events.push(buildEvent(
      playerId, DELTA_POOL_PRESSURE_HARD, "pool_pressure",
      "Forced off comfort: no signature champions available",
      ctx.seriesId,
    ));
  } else {
    events.push(buildEvent(
      playerId, DELTA_POOL_PRESSURE_SOFT, "pool_pressure",
      `Forced off comfort: only ${fewest} signature champion${fewest === 1 ? "" : "s"} available`,
      ctx.seriesId,
    ));
  }
}

// ─── Trigger: leadership influence (every 2 series) ─────────────────────────

/** Echipa userului a pierdut seria (mai multe jocuri pierdute decât câștigate). */
function controlledSeriesLost(ctx: SpiritSeriesContext): boolean {
  const won = ctx.games.filter((game) => game.winnerSide === game.controlledSide).length;
  return ctx.games.length - won > won;
}

function applyLeadershipTriggers(
  perPlayerEvents: Map<string, SpiritEvent[]>,
  ctx: SpiritSeriesContext,
): void {
  // Cycle gate — only fire on every Nth series involving the controlled team.
  const cycleAfterIncrement = ctx.leadershipCycleCounter + 1;
  if (cycleAfterIncrement % LEADERSHIP_CYCLE_INTERVAL !== 0) return;

  // PLAYER_TRAITS faza 3: liderul e shotcaller-ul echipei (înainte: cel mai bun leadership, doar de la 80).
  // Cu 2+ shotcalleri, cel cu leadership mai mare; fără shotcaller, fără influență.
  let bestLeaderId: string | null = null;
  let bestLeaderScore = -Infinity;

  for (const role of ["top", "jungle", "mid", "adc", "support"] as Role[]) {
    const playerId = ctx.controlledRoster[role];
    if (!playerId) continue;
    const player = ctx.playersById.get(playerId);
    if (!player || !getActiveTrait(player, "shotcaller")) continue;
    const leadership = player.advancedProfile?.hiddenTraits?.leadership ?? 50;
    if (leadership > bestLeaderScore) {
      bestLeaderScore = leadership;
      bestLeaderId = playerId;
    }
  }

  if (!bestLeaderId) return;

  const leaderSpirit = ctx.currentSpirits[bestLeaderId] ?? SPIRIT_INITIAL_VALUE;

  let delta = 0;
  let reason: SpiritReason = "leadership_boost";
  let details = "";

  if (leaderSpirit >= LEADERSHIP_BOOST_SPIRIT_FLOOR) {
    delta = DELTA_LEADERSHIP_BOOST;
    reason = "leadership_boost";
    details = "Team leader is motivated";
  } else if (leaderSpirit < LEADERSHIP_DRAIN_SPIRIT_CEIL && controlledSeriesLost(ctx)) {
    // SPIRIT_VOLATILITY (decizia după prima calibrare): un lider nemulțumit trage echipa în jos doar după o înfrângere.
    delta = DELTA_LEADERSHIP_DRAIN;
    reason = "leadership_drain";
    details = "Team leader is struggling";
  } else {
    return; // neutral leader spirit → no influence
  }

  // Se aplică celorlalți jucători, nu liderului însuși (altfel spirala se întreține singură).
  for (const role of ["top", "jungle", "mid", "adc", "support"] as Role[]) {
    const playerId = ctx.controlledRoster[role];
    if (!playerId || playerId === bestLeaderId) continue;
    const events = perPlayerEvents.get(playerId) ?? [];
    // PLAYER_TRAITS §8.3: un follower simte mai tare un lider motivat.
    const follower = delta > 0 && getActiveTrait(ctx.playersById.get(playerId), "follower");
    if (follower) events.push(buildEvent(playerId, Math.round(delta * TRUSTED_FOLLOWER_SCALE), "trusted_follower", "Trusts the team leader's calls", ctx.seriesId));
    else events.push(buildEvent(playerId, delta, reason, details, ctx.seriesId));
    perPlayerEvents.set(playerId, events);
  }
}

// ─── Streak triggers (3-series win/loss) ────────────────────────────────────

function applyStreakBonus(
  events: SpiritEvent[],
  playerId: string,
  newSeriesWins: number,
  newSeriesLosses: number,
  seriesId: string,
): void {
  if (newSeriesWins === STREAK_LIMIT) {
    events.push(buildEvent(
      playerId, DELTA_WIN_STREAK_3, "win_streak_3",
      `${STREAK_LIMIT}-series win streak`,
      seriesId,
    ));
  }
  if (newSeriesLosses === STREAK_LIMIT) {
    events.push(buildEvent(
      playerId, DELTA_LOSS_STREAK_3, "loss_streak_3",
      `${STREAK_LIMIT}-series loss streak`,
      seriesId,
    ));
  }
}

// ─── Trigger: carried alone, lost ──────────────────────────────────────────
//
// SPIRIT_VOLATILITY §1: într-o serie pierdută, jucătorul a jucat cel puțin la nivelul lui (media gap-ului ≥
// CARRIED_ALONE_PERSONAL_GAP), iar coechipierii au fost în medie sub așteptări cu cel puțin marja.
// The player carried but the team failed.  Distinct frustration profile.

function applyCarriedAloneTrigger(
  events: SpiritEvent[],
  playerId: string,
  rows: PlayerGameRow[],
  isLoss: boolean,
  ctx: SpiritSeriesContext,
): void {
  if (!isLoss || rows.length === 0) return;

  const personalGap = rows.reduce((s, r) => s + r.gap, 0) / rows.length;
  if (personalGap < CARRIED_ALONE_PERSONAL_GAP) return;

  // Collect teammate gaps (score − expected) from all games of the controlled side this player
  // played in.  A "teammate" is anyone on the same side, in the same game,
  // who is NOT this player.
  const teammateGaps: number[] = [];
  for (const game of ctx.games) {
    const playerEntry = game.playerEntries.find((e) => e.playerId === playerId);
    if (!playerEntry) continue;
    const playerSide = playerEntry.side;
    for (const entry of game.playerEntries) {
      if (entry.playerId === playerId) continue;
      if (entry.side !== playerSide) continue;
      const teammate = ctx.playersById.get(entry.playerId);
      if (!teammate) continue;
      teammateGaps.push(entry.score - expectedScore(teammate, entry.role));
    }
  }
  if (teammateGaps.length === 0) return;

  const teammateGap = teammateGaps.reduce((s, v) => s + v, 0) / teammateGaps.length;
  if (teammateGap > -margin()) return;

  events.push(buildEvent(
    playerId, DELTA_CARRIED_ALONE_LOST, "carried_alone_lost",
    "Carried alone — team couldn't follow",
    ctx.seriesId,
  ));
}

// ─── Hidden-trait multiplier (composure / volatility) ──────────────────────
//
// Modulate the magnitude (not sign) of every delta event for a player
// based on their personality.  Stoic players (high composure) absorb hits
// and highs more calmly; volatile players (high volatility) swing harder.
// SPIRIT_VOLATILITY §6: continuu, pentru toți jucătorii.

export function personalityMultiplier(player: Player | undefined): number {
  // Centrat pe mediana jucătorilor din echipe (un jucător „obișnuit” are ×1,0).
  const center = DRAFT_THINKING_CONFIG.spirit.personalityCenter;
  const composure  = player?.advancedProfile?.hiddenTraits?.composure  ?? center.composure;
  const volatility = player?.advancedProfile?.hiddenTraits?.volatility ?? center.volatility;
  return clamp(
    1 + (VOLATILITY_WEIGHT * (volatility - center.volatility)) / 100 - (COMPOSURE_WEIGHT * (composure - center.composure)) / 100,
    PERSONALITY_MULTIPLIER_MIN,
    PERSONALITY_MULTIPLIER_MAX,
  );
}

function applyTraitMultiplier(events: SpiritEvent[], player: Player): SpiritEvent[] {
  const multiplier = personalityMultiplier(player);

  if (multiplier === 1.0) return events;

  return events.map((event) => ({
    ...event,
    delta: Math.round(event.delta * multiplier),
  }));
}

// ─── SPIRIT_VOLATILITY §3: miza seriei ──────────────────────────────────────

export type SeriesStake = "regular" | "playoff" | "international" | "final";

/**
 * Etapa din id-ul seriei: finala unui playoff de ligă (`lck-playoff-gf-…` / `-final-`) sau a unei internaționale
 * (bracket / knockout, `final` / `gf`); decider-ul GSL nu e o finală.
 */
export function seriesStakeOf(seriesId: string): SeriesStake {
  const id = seriesId.toLowerCase();
  if (getInternationalIdFromSeriesId(id)) {
    return /^[a-z-]+-\d{4}-(bracket|knockout)-(final|gf)-/.test(id) ? "final" : "international";
  }
  if (/-playoff-(gf|final)-/.test(id)) return "final";
  return id.includes("-playoff-") ? "playoff" : "regular";
}

function applyStake(events: SpiritEvent[], stake: SeriesStake): SpiritEvent[] {
  const factor = DRAFT_THINKING_CONFIG.spirit.stake[stake];
  if (factor === 1) return events;
  return events.map((event) => ({ ...event, delta: Math.round(event.delta * factor) }));
}

/** Titlul (finală câștigată) sau finala pierdută, pentru fiecare jucător care a jucat-o. */
function applyFinalTriggers(
  events: SpiritEvent[],
  playerId: string,
  seriesId: string,
  isWin: boolean,
  isLoss: boolean,
): void {
  if (seriesStakeOf(seriesId) !== "final") return;
  const international = getInternationalIdFromSeriesId(seriesId);
  if (isWin) {
    events.push(buildEvent(playerId, DELTA_WON_TITLE, "won_title", international ? "Won the tournament" : "Won the league title", seriesId));
  } else if (isLoss) {
    events.push(buildEvent(playerId, DELTA_LOST_FINAL, "lost_final", "Lost the final", seriesId));
  }
}

// ─── SPIRIT_VOLATILITY §2: mulțumirea se tocește ────────────────────────────

const PERSONAL_POSITIVE: SpiritReason[] = ["game_mvp", "series_mvp", "above_expectations", "playstyle_fulfilled"];

function applyComfortZone(events: SpiritEvent[], playerId: string, startSpirit: number, seriesId: string): void {
  if (startSpirit < COMFORT_ZONE_SPIRIT) return;
  if (events.some((event) => PERSONAL_POSITIVE.includes(event.reason))) return;
  events.push(buildEvent(
    playerId, startSpirit >= COMFORT_ZONE_SPIRIT_HIGH ? DELTA_COMFORT_ZONE_HIGH : DELTA_COMFORT_ZONE, "comfort_zone",
    "Comfortable: needs a new challenge",
    seriesId,
  ));
}

// ─── SPIRIT_VOLATILITY §4: oboseala ─────────────────────────────────────────

/** Cât adaugă seria la oboseala fiecărui jucător care a jucat-o. */
export function seriesLoad(bo: SeriesBestOf, seriesId: string): number {
  const fatigue = DRAFT_THINKING_CONFIG.spirit.fatigue;
  const base = fatigue.perSeries[bo] ?? 1;
  return getInternationalIdFromSeriesId(seriesId) ? base * fatigue.internationalFactor : base;
}

// ─── SPIRIT_VOLATILITY §5: evenimentele personale ───────────────────────────

/** Zarul determinist al unui eveniment: aceeași serie și același jucător dau mereu același rezultat (FNV-1a). */
function roll(...parts: string[]): number {
  let hash = 2166136261;
  for (const char of parts.join(":")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  // Amestecul final (murmur3 fmix32): șiruri aproape identice dau zaruri independente.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 2 ** 32;
}

/**
 * Seed-ul seriei: id-ul seriei + split-ul. Id-urile sezonului regulat se repetă în fiecare split, deci fără split
 * aceleași serii ar da aceleași zaruri în fiecare an; o reîncărcare (același split) dă în continuare același rezultat.
 */
const seriesSeed = (ctx: SpiritSeriesContext) => `${ctx.seriesId}@${ctx.splitNumber ?? 0}`;

function isStar(player: Player): boolean {
  return calculateOverall(player.stats) >= STAR_OVR;
}

function isImportOnTeam(player: Player, teamSlug: string): boolean {
  const region = getTeams().find((team) => team.slug === teamSlug)?.region.toLowerCase() ?? "";
  return isLeagueRegion(region) && isImportForRegion(player, region);
}

/** Contoarele seriei și evenimentele mici ale unui jucător (§5.2), plus seriile din slump (§5.1). */
function applyPersonalEvents(
  events: SpiritEvent[],
  playerId: string,
  player: Player,
  rows: PlayerGameRow[],
  ctx: SpiritSeriesContext,
  status: PlayerSpiritStatus,
  result: { isWin: boolean; isCloseLoss: boolean; above: boolean; below: boolean },
): PlayerSpiritStatus {
  const chances = DRAFT_THINKING_CONFIG.spirit.smallEvents;
  const gameMvps = rows.filter((row) => row.isGameMvp).length;
  const wonTitle = result.isWin && seriesStakeOf(ctx.seriesId) === "final";
  const next: PlayerSpiritStatus = {
    ...status,
    gamesPlayed: status.gamesPlayed + rows.length,
    seriesInRow: status.seriesInRow + 1,
    titles: status.titles + (wonTitle ? 1 : 0),
    gameMvps: status.gameMvps + gameMvps,
    recentBelow: [result.below, ...status.recentBelow].slice(0, 2),
  };

  // §5.1: o serie din slump. Un Game MVP sau o serie peste așteptări scurtează slump-ul cu încă o serie.
  let slumpEnded = false;
  if (status.slumpRemaining > 0) {
    events.push(buildEvent(playerId, DELTA_STILL_STRUGGLING, "still_struggling", "Still struggling", ctx.seriesId));
    const step = 1 + (gameMvps > 0 || result.above ? 1 : 0);
    next.slumpRemaining = Math.max(0, status.slumpRemaining - step);
    if (next.slumpRemaining === 0) {
      slumpEnded = true;
      events.push(buildEvent(playerId, DELTA_BACK_ON_TRACK, "back_on_track", "Back on track", ctx.seriesId));
    }
  }

  // §5.2: importurile, la o internațională (departe de casă) sau după ≥ 6 serii la rând.
  const abroad = getInternationalIdFromSeriesId(ctx.seriesId) !== null;
  if (
    (abroad || next.seriesInRow >= HOMESICK_SERIES_IN_ROW) &&
    isImportOnTeam(player, ctx.controlledTeamSlug) &&
    roll(seriesSeed(ctx), playerId, "homesick") < chances.homesick
  ) {
    events.push(buildEvent(playerId, DELTA_HOMESICK, "homesick", "Misses home", ctx.seriesId));
  }
  if (isStar(player) && result.below && roll(seriesSeed(ctx), playerId, "criticized") < chances.criticized) {
    events.push(buildEvent(playerId, DELTA_CRITICIZED, "criticized", "Criticized in the media", ctx.seriesId));
  }
  if ((result.isCloseLoss || slumpEnded) && roll(seriesSeed(ctx), playerId, "fans") < chances.fanSupport) {
    events.push(buildEvent(playerId, DELTA_FAN_SUPPORT, "fan_support", "Big support from the fans", ctx.seriesId));
  }

  // Milestone-ul nu e aleator: al 100-lea joc, primul titlu, primul Game MVP (cel mult unul pe serie).
  const milestone =
    status.gamesPlayed < MILESTONE_GAMES && next.gamesPlayed >= MILESTONE_GAMES ? "100th game"
    : status.titles === 0 && next.titles > 0 ? "First title"
    : status.gameMvps === 0 && next.gameMvps > 0 ? "First Game MVP"
    : null;
  if (milestone) {
    events.push(buildEvent(playerId, DELTA_MILESTONE, "milestone", `Personal milestone: ${milestone}`, ctx.seriesId));
  }
  return next;
}

/** §5.2: doi shotcalleri sau ≥ 2 resource_hog printre cei care au jucat seria → tensiune, −3 la amândoi. */
function applyTeamTension(perPlayerEvents: Map<string, SpiritEvent[]>, ctx: SpiritSeriesContext, played: string[]): void {
  const withTrait = (trait: "shotcaller" | "resource_hog") =>
    played.filter((id) => {
      const player = ctx.playersById.get(id);
      return player ? hasTrait(player, trait) : false;
    });
  const shotcallers = withTrait("shotcaller");
  const pair = shotcallers.length >= 2 ? shotcallers.slice(0, 2) : withTrait("resource_hog").slice(0, 2);
  if (pair.length < 2) return;
  if (roll(seriesSeed(ctx), "team-tension") >= DRAFT_THINKING_CONFIG.spirit.smallEvents.teamTension) return;
  const [first, second] = pair.map((id) => ctx.playersById.get(id)?.name ?? "a teammate");
  for (const [index, playerId] of pair.entries()) {
    perPlayerEvents.get(playerId)?.push(buildEvent(
      playerId, DELTA_TEAM_TENSION, "team_tension",
      `Tension in the team (with ${index === 0 ? second : first})`,
      ctx.seriesId,
    ));
  }
}

/** §5.1: șansa de slump a unui jucător după seria asta (× factorii din spec). */
function slumpChance(player: Player, status: PlayerSpiritStatus, load: number, stake: SeriesStake): number {
  const composure = player.advancedProfile?.hiddenTraits?.composure ?? 50;
  const volatility = player.advancedProfile?.hiddenTraits?.volatility ?? 50;
  const fatigue = getFatigueLevel(load);
  let chance = DRAFT_THINKING_CONFIG.spirit.slump.baseChance;
  if (isStar(player)) chance *= 1.5;
  if (fatigue === "Medium") chance *= 1.5;
  if (fatigue === "High") chance *= 2.5;
  if (status.recentBelow.some(Boolean)) chance *= 1.5;
  if (composure < 40) chance *= 1.5;
  if (composure > 75) chance *= 0.5;
  if (volatility > 70) chance *= 1.3;
  if (stake !== "regular") chance *= 1.3;
  return chance;
}

/**
 * §7: discuția managerului cu un jucător (o dată pe split). Seed din playerId + split, deci o reîncărcare nu schimbă
 * rezultatul. Un jucător volatil poate reacționa prost; discuția se consumă oricum.
 */
export function computeTalk(
  player: Player,
  spirit: number,
  status: PlayerSpiritStatus,
  splitNumber: number,
): { events: SpiritEvent[]; newValue: number; newStatus: PlayerSpiritStatus } {
  const volatility = player.advancedProfile?.hiddenTraits?.volatility ?? 50;
  const events: SpiritEvent[] = [];
  const newStatus: PlayerSpiritStatus = { ...status, talkedSplit: splitNumber };
  const talk = (delta: number, reason: SpiritReason, details: string) =>
    events.push({ ...buildEvent(player.id, delta, reason, details, ""), seriesId: undefined });

  if (volatility >= TALK_RISK_VOLATILITY && roll(player.id, String(splitNumber), "talk") < TALK_RISK_CHANCE) {
    talk(DELTA_TALK_BAD, "talk_bad", "The talk didn't go well");
  } else if (status.slumpRemaining > 0) {
    newStatus.slumpRemaining = Math.max(0, status.slumpRemaining - TALK_SLUMP_SERIES);
    talk(DELTA_TALK_SLUMP, "talk_good", "Had a good talk");
    if (newStatus.slumpRemaining === 0) talk(DELTA_BACK_ON_TRACK, "back_on_track", "Back on track");
  } else {
    talk(spirit < TALK_LOW_SPIRIT ? DELTA_TALK_LOW : DELTA_TALK, "talk_good", "Had a good talk");
  }

  let running = spirit;
  const stamped = events.map((event) => {
    running = clamp(running + event.delta, SPIRIT_MIN, SPIRIT_MAX);
    return { ...event, newValue: running };
  });
  return { events: stamped, newValue: running, newStatus };
}

/** Cât durează slump-ul: 3–5 serii, mai scurt cu composure mare (cu seed). */
function slumpDuration(player: Player, seed: string): number {
  const composure = player.advancedProfile?.hiddenTraits?.composure ?? 50;
  const raw = SLUMP_SERIES_MAX - (2 * composure) / 100 + (roll(seed, player.id, "slump-length") - 0.5);
  return clamp(Math.round(raw), SLUMP_SERIES_MIN, SLUMP_SERIES_MAX);
}

// ─── Asymmetric cap & event reconciliation ──────────────────────────────────

function getEffectiveCaps(currentSpirit: number): { positive: number; negative: number } {
  for (const band of CAP_BANDS) {
    if (currentSpirit >= band.min && currentSpirit <= band.max) {
      return { positive: band.positive, negative: band.negative };
    }
  }
  // Defensive fallback (shouldn't hit — spirit is always clamped to [10,100]).
  return { positive: +12, negative: -15 };
}

/**
 * Caps the cumulative delta. Event order is preserved; if the cap clips, a separate "Series limit" event takes back the
 * overflow (SPIRIT_VOLATILITY: înainte se modifica ultimul eveniment, de ex. „Team leader is motivated −4 (capped)”).
 */
function applyCapToEvents(
  events: SpiritEvent[],
  currentSpirit: number,
  stake: SeriesStake,
): { totalDelta: number; events: SpiritEvent[] } {
  if (events.length === 0) return { totalDelta: 0, events: [] };

  const sumRaw = events.reduce((s, e) => s + e.delta, 0);
  const caps = getEffectiveCaps(currentSpirit);
  const positive = caps.positive;
  // SPIRIT_VOLATILITY §3: la finale, plafonul negativ crește (o finală pierdută poate durea mai mult).
  const negative = stake === "final" ? Math.min(caps.negative, DRAFT_THINKING_CONFIG.spirit.stake.finalNegativeCap) : caps.negative;
  const cappedTotal = clamp(sumRaw, negative, positive);

  if (cappedTotal === sumRaw) {
    return { totalDelta: cappedTotal, events };
  }

  const overflow = sumRaw - cappedTotal;
  const last = events[events.length - 1];
  const limit = buildEvent(last.playerId, -overflow, "series_limit", "Series limit", last.seriesId ?? "");
  return { totalDelta: cappedTotal, events: [...events, limit] };
}

// ─── Streak update helper ───────────────────────────────────────────────────

function updateSeriesStreaks(
  prev: PlayerStreaks,
  isWin: boolean,
  isLoss: boolean,
  newOffComfortGames: number,
): PlayerStreaks {
  return {
    offComfortGames: newOffComfortGames,
    seriesWins:   isWin  ? prev.seriesWins + 1   : 0,
    seriesLosses: isLoss ? prev.seriesLosses + 1 : 0,
  };
}

// ─── Main entry: compute deltas for the entire series ───────────────────────

export function computeSeriesSpiritDeltas(
  ctx: SpiritSeriesContext,
): SpiritDeltaResult[] {
  const perPlayerEvents = new Map<string, SpiritEvent[]>();
  const perPlayerStreakUpdate = new Map<string, PlayerStreaks>();
  const perPlayerLoad = new Map<string, number>();
  const perPlayerStatus = new Map<string, PlayerSpiritStatus>();
  const played: string[] = [];
  const stake = seriesStakeOf(ctx.seriesId);
  const addedLoad = seriesLoad(ctx.bo, ctx.seriesId);

  // ── Per-player triggers (everything except leadership) ───────────────────
  for (const role of ["top", "jungle", "mid", "adc", "support"] as Role[]) {
    const playerId = ctx.controlledRoster[role];
    if (!playerId) continue;
    const player = ctx.playersById.get(playerId);
    if (!player) continue;

    const events: SpiritEvent[] = [];
    const rows = buildPlayerGameRows(ctx, playerId, player);

    const status = ctx.currentStatus?.[playerId] ?? emptySpiritStatus();
    if (rows.length === 0) {
      // Player didn't appear in this series — skip (substitution / role-swap).
      perPlayerEvents.set(playerId, events);
      perPlayerStreakUpdate.set(playerId, ctx.currentStreaks[playerId] ?? emptyStreaks());
      perPlayerStatus.set(playerId, { ...status, seriesInRow: 0 });
      continue;
    }
    played.push(playerId);

    const { isWin, isLoss, isCloseLoss } = applySeriesResult(events, playerId, rows, ctx.seriesId, ctx.bo);

    const { above, below } = applyExpectationTriggers(events, playerId, player, rows, ctx.seriesId);
    applyMvpTriggers(events, playerId, rows, ctx.seriesMvpPlayerId, ctx.seriesId, isLoss);
    applyComfortTriggers(events, playerId, rows, ctx.seriesId);
    applyTraitTriggers(events, playerId, player, rows, ctx, isWin, isLoss);
    applyDraftTraitTriggers(events, playerId, player, rows, ctx, isWin, isLoss);
    applyMacroTraitTriggers(events, playerId, player, ctx, isWin, isLoss);
    applyCarriedAloneTrigger(events, playerId, rows, isLoss, ctx);
    applyFinalTriggers(events, playerId, ctx.seriesId, isWin, isLoss);

    // SPIRIT_VOLATILITY §4: obosit la începutul seriei (High) → −1; seria se adaugă la oboseală.
    const startLoad = ctx.currentLoad?.[playerId] ?? 0;
    if (getFatigueLevel(startLoad) === "High") {
      events.push(buildEvent(playerId, DELTA_TIRED, "tired", "Tired", ctx.seriesId));
    }
    perPlayerLoad.set(playerId, startLoad + addedLoad);

    const prevStreaks = ctx.currentStreaks[playerId] ?? emptyStreaks();
    const newOffComfort = updateOffComfortStreakAndApply(
      events, playerId, rows, prevStreaks.offComfortGames, ctx.seriesId,
    );

    applyPoolPressureTrigger(events, playerId, player, rows, ctx);

    // Update streaks (apply BEFORE streak bonuses so we know post-update values).
    const newStreaks = updateSeriesStreaks(
      prevStreaks, isWin, isLoss, newOffComfort,
    );
    applyStreakBonus(events, playerId, newStreaks.seriesWins, newStreaks.seriesLosses, ctx.seriesId);

    // PLAYER_TRAITS §7.4: un signature_player resimte mai tare presiunea pe pool și campionii off-comfort.
    applySignatureScaling(events, player);

    // SPIRIT_VOLATILITY §5: seriile din slump, evenimentele mici, milestone-urile.
    perPlayerStatus.set(playerId, applyPersonalEvents(events, playerId, player, rows, ctx, status, { isWin, isCloseLoss, above, below }));

    // SPIRIT_VOLATILITY §2: după toate trigger-ele (știm dacă a avut ceva personal pozitiv).
    applyComfortZone(events, playerId, ctx.currentSpirits[playerId] ?? SPIRIT_INITIAL_VALUE, ctx.seriesId);

    // Apply hidden-trait multiplier AFTER all triggers have produced raw
    // events but BEFORE the cap (so the cap evaluates personality-adjusted
    // magnitudes).  Leadership events are not yet present here — they are
    // intentionally exempt from trait multiplier (leadership is external).
    const traitAdjusted = applyTraitMultiplier(events, player);
    perPlayerEvents.set(playerId, traitAdjusted);
    perPlayerStreakUpdate.set(playerId, newStreaks);
  }

  // ── Leadership influence (post player triggers, every 2 cycles) ──────────
  applyLeadershipTriggers(perPlayerEvents, ctx);
  // SPIRIT_VOLATILITY §5.2: tensiunea din echipă (ca leadership-ul, fără multiplicatorul de personalitate).
  applyTeamTension(perPlayerEvents, ctx, played);

  // §5.1: cel mult un slump activ în roster (inclusiv unul care continuă după seria asta).
  let rosterInSlump = [...perPlayerStatus.values()].some((status) => status.slumpRemaining > 0);

  // ── Apply asymmetric caps & build result ─────────────────────────────────
  const results: SpiritDeltaResult[] = [];

  for (const [playerId, events] of perPlayerEvents.entries()) {
    const currentSpirit = ctx.currentSpirits[playerId] ?? SPIRIT_INITIAL_VALUE;
    // SPIRIT_VOLATILITY §3: miza (pe toate efectele seriei, și leadership-ul), apoi plafonul.
    const { totalDelta, events: cappedEvents } = applyCapToEvents(applyStake(events, stake), currentSpirit, stake);
    const player = ctx.playersById.get(playerId);
    let status = perPlayerStatus.get(playerId) ?? emptySpiritStatus();
    const load = perPlayerLoad.get(playerId);

    // Revenirea spre mijloc, după plafon, la cei care au jucat seria: nu rămâne nimeni blocat sus sau jos.
    if (load !== undefined) {
      const { target, k } = DRAFT_THINKING_CONFIG.spirit.reversion;
      const afterCap = clamp(currentSpirit + totalDelta, SPIRIT_MIN, SPIRIT_MAX);
      const move = Math.round((target - afterCap) * k);
      if (move !== 0) {
        cappedEvents.push(buildEvent(playerId, move, "balance", move > 0 ? "Finding balance" : "Settling down", ctx.seriesId));
      }
    }

    // §5.1: slump-ul vine după plafon (nu intră în el), doar la cei care au jucat, cu cooldown de un an.
    let slumpStarted = false;
    const cooldown = DRAFT_THINKING_CONFIG.spirit.slump.cooldownSplits;
    const cooledDown =
      status.lastSlumpSplit === null || ctx.splitNumber === undefined || ctx.splitNumber - status.lastSlumpSplit >= cooldown;
    if (
      player && load !== undefined && !rosterInSlump && cooledDown &&
      roll(seriesSeed(ctx), playerId, "slump") < slumpChance(player, status, load, stake)
    ) {
      slumpStarted = true;
      rosterInSlump = true;
      const delta = clamp(Math.round(DELTA_SLUMP * personalityMultiplier(player)), SLUMP_DELTA_MIN, SLUMP_DELTA_MAX);
      cappedEvents.push(buildEvent(playerId, delta, "mental_slump", "Going through a rough patch mentally", ctx.seriesId));
      status = { ...status, slumpRemaining: slumpDuration(player, seriesSeed(ctx)), lastSlumpSplit: ctx.splitNumber ?? null };
    }
    const finalDelta = cappedEvents.reduce((sum, event) => sum + event.delta, 0);
    const newValue = clamp(currentSpirit + finalDelta, SPIRIT_MIN, SPIRIT_MAX);

    // Stamp newValue progressively across events so the UI can show the
    // running total if desired.
    let running = currentSpirit;
    const stampedEvents = cappedEvents.map((event) => {
      running = clamp(running + event.delta, SPIRIT_MIN, SPIRIT_MAX);
      return { ...event, newValue: running };
    });

    results.push({
      playerId,
      events: stampedEvents,
      totalDelta: finalDelta,
      newValue,
      newStreaks: perPlayerStreakUpdate.get(playerId) ?? emptyStreaks(),
      newLoad: load,
      newStatus: status,
      slumpStarted,
    });
  }

  return results;
}