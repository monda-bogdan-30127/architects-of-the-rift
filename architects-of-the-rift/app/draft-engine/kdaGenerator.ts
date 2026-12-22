// ═══════════════════════════════════════════════════════════════════════════
// KDA Generator (v3 — budget-safe, score-influenced)
//
// Principles:
//   1) Team kills are a hard budget.
//   2) Enemy deaths are the exact same hard budget.
//   3) Player score influences distribution, but never rewrites kills/deaths.
//   4) Bad individual games can naturally produce sub-1.0 KDA.
//   5) Role identity still matters (ADC/MID get more kills, SUPPORT more assists).
//
// IMPORTANT INVARIANT:
//   blue kills === red deaths
//   red kills  === blue deaths
// ═══════════════════════════════════════════════════════════════════════════

import type { Role } from "@/app/types/champion";
import type { PlayerGameScore, MatchProfile, MatchFlowLabel } from "./matchSimulationTypes";
import { getChampionByIdSafe, clamp, seededNoise } from "./matchSimulationUtils";
import { getChampionStatsForRole } from "./championRoleStatsSystem";
import { getChampionKdaType, KDA_TYPE_FACTOR } from "./championKdaType";
import { getPlayerByIdSafe } from "./matchSimulationUtils";
import { getActiveTrait } from "@/app/utils/playerTraitUtils";
import { getResourceDemand } from "./championResource";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";
import { isSideLaner, readCompIdentity } from "./compIdentity";
import { champions } from "@/app/data/champions";

// ─── KDA_WORLDS_2026: constantele generatorului ─────────────────────────────
// KDA-ul se generează după rezultat (nu decide meciul), deci constantele stau aici, nu în draftThinkingConfig.
export const KDA_CONFIG = {
  /**
   * Cotele pe rol: pornite de la Worlds 2026 Main Event (§1.2: cota din kill-urile / death-urile echipei și
   * asist-uri / (kill-urile echipei − kill-urile proprii)), apoi ajustate ca REZULTATUL (după nota jucătorului,
   * factorul de campion și zgomot) să iasă pe valorile reale (scripts/kda-calibration.ts). Normalizate la alocare.
   */
  roleProfile: {
    top:     { killWeight: 0.200, deathWeight: 0.193, assistBase: 0.425 },
    jungle:  { killWeight: 0.205, deathWeight: 0.222, assistBase: 0.605 },
    mid:     { killWeight: 0.257, deathWeight: 0.193, assistBase: 0.522 },
    adc:     { killWeight: 0.290, deathWeight: 0.204, assistBase: 0.507 },
    support: { killWeight: 0.049, deathWeight: 0.194, assistBase: 0.741 },
  } as Record<Role, { killWeight: number; deathWeight: number; assistBase: number }>,
  /** Factorul de campion (§3.2): death-uri × f^(−deathExponent), participare × f^assistExponent, kill-uri × f^killExponent. */
  deathExponent: 1,
  assistExponent: 0.25,
  killExponent: 0.3,
  /** shrink = pick-uri / (pick-uri + shrinkPicks) între KDA-ul de pro relativ și factorul pe tip. */
  shrinkPicks: 15,
  factorMin: 0.7,
  factorMax: 1.4,
  /**
   * PLAYTEST_1_FIXES §2.3 — nota care intră în generator e performanceScore (înainte de KDA): scoreNorm =
   * (nota − scoreFloor) / 6. Era 4 pe nota veche (media 7,84); coborât cu cât a scăzut media după baza corectată,
   * ca participarea și împărțirea pe jucători să rămână ca înainte (KDA-ul pe rol în ±10% față de Worlds).
   */
  scoreFloor: 2.9,
  /**
   * PLAYTEST_1_FIXES §2.3 — nota finală = performanceWeight × performanceScore + statlineWeight × statlineScore,
   * cu statlineScore (0–10) relativ la rol din ce vede userul: KDA, KP și (la carry-uri) cota de kill-uri.
   */
  /**
   * PLAYTEST_1_FIXES §11 — kill-urile pe evenimente. earlyShare: cât din kill-uri vin din early (solo kill, gank,
   * 2v2 pe bot), restul din skirmish-uri și teamfight-uri; mixurile sunt ponderi. fightRate: probabilitatea de a intra
   * într-un teamfight / skirmish pe rol (de aici KP-ul); un laner singur (weakside / cerere mică) și side-laner-ul
   * dintr-o compoziție 1-3-1 intră mai rar. soloRole × (laneScore / 5)^soloLaneExponent: cine ia solo kill-urile.
   */
  events: {
    earlyShare: { snowball: 0.42, standard: 0.32, scaling: 0.22 } as Record<string, number>,
    earlyMix: { solo: 0.3, gank: 0.4, bot: 0.3 },
    lateMix: { skirmish: 0.25, teamfight: 0.75 },
    fightRate: { top: 0.75, jungle: 0.8, mid: 0.86, adc: 0.8, support: 0.96 } as Record<Role, number>,
    /** Pe rol: × killWeight la alegerea celui care ia kill-ul, × deathWeight la alegerea victimei (cotele Worlds). */
    killRole: { top: 1.4, jungle: 0.75, mid: 1.1, adc: 0.9, support: 0.75 } as Record<Role, number>,
    victimRole: { top: 1, jungle: 1.5, mid: 0.9, adc: 1, support: 0.8 } as Record<Role, number>,
    fightScoreSwing: 0.3,
    fightNoise: 0.1,
    loneFightFactor: 0.82,
    loneDeathFactor: 0.85,
    sideLanerFightFactor: 0.55,
    sideLanerSoloFactor: 2.5,
    soloRole: { top: 1, jungle: 0.3, mid: 0.9, adc: 0.5, support: 0.05 } as Record<Role, number>,
    soloLaneExponent: 1.5,
    gankLane: { top: 1, mid: 1, bot: 1.1 },
    gankSideBoost: 1.8,
    gankSupportJoin: 0.75,
    gankDoubleKill: 0.15,
    botSupportJoin: 0.85,
    botDoubleKill: 0.3,
    skirmishDoubleKill: 0.35,
    teamfightMaxKills: 4,
    assistChance: { solo: 0, gank: 1, bot: 1, skirmish: 0.95, teamfight: 0.95 } as Record<"solo" | "gank" | "bot" | "skirmish" | "teamfight", number>,
  },
  rating: {
    /** Worlds 2026 Main Event: KDA cumulat și KP pe rol (KDA_WORLDS_2026 §1.1). */
    roleKda: { top: 2.63, jungle: 3.57, mid: 3.94, adc: 3.55, support: 3.5 } as Record<Role, number>,
    roleKp: { top: 0.53, jungle: 0.74, mid: 0.68, adc: 0.68, support: 0.77 } as Record<Role, number>,
    /** statline = base + kdaWeight × kdaTerm + kpWeight × kpTerm + killShareWeight × killShareTerm ± winSwing. */
    base: 6,
    kdaWeight: 0.9,
    kpWeight: 0.3,
    kpScale: 0.15,
    /** Doar la carry-uri (top, mid, adc): cota de kill-uri față de cota tipică a rolului (killWeight normalizat). */
    killShareWeight: 0.3,
    killShareScale: 0.15,
    winSwing: 0,
    performanceWeight: 0.5,
    statlineWeight: 0.5,
    /**
     * PLAYTEST_1_FIXES §11 / §2.4 — abaterea medie a notei de performanță pe rol (media pe 3 seed-uri, 300 de jocuri
     * fiecare), scăzută din performanceScore doar la nota finală (nu la generarea KDA-ului). Cauza la jungle:
     * laneModifier ((laneScore − 5) × 0,34), +1,10 față de +0,63 la top, plus fitModifier (+0,06). Constante, nu dinamice.
     */
    rolePerformanceOffset: { top: -0.23, jungle: 0.37, mid: -0.11, adc: 0.05, support: -0.09 } as Record<Role, number>,
    /** Coada de sus a notei finale: peste compressionStart, start + ln(1 + exces) × compressionFactor. */
    compressionStart: 8.5,
    compressionFactor: 0.45,
  },
};

const ROLE_PROFILE = KDA_CONFIG.roleProfile;

// ─── Factorul de campion (§3.2) ─────────────────────────────────────────────
/** Mediana KDA-ului de pro pe rol, pe campionii cu pick-uri pe acel rol (o dată). */
const roleKdaMedians = new Map<Role, number>();
function roleKdaMedian(role: Role): number {
  const cached = roleKdaMedians.get(role);
  if (cached !== undefined) return cached;
  const values = champions
    .filter((champion) => champion.roles.includes(role))
    .map((champion) => getChampionStatsForRole(champion, role))
    .filter((stats) => (stats.picks ?? 0) > 0 && typeof stats.kda === "number")
    .map((stats) => stats.kda as number)
    .sort((a, b) => a - b);
  const median = values.length ? values[Math.floor(values.length / 2)] : 3;
  roleKdaMedians.set(role, median);
  return median;
}

const kdaFactorCache = new Map<string, number>();
/**
 * 1 = media rolului. Din KDA-ul de pro relativ la mediana rolului, micșorat spre factorul pe tip după numărul de
 * pick-uri (shrink = pick-uri / (pick-uri + 15)); fără pick-uri, doar tipul. Limitat la 0,7–1,4.
 */
function getChampionKdaFactor(championId: string, role: Role): number {
  const key = `${championId}:${role}`;
  const cached = kdaFactorCache.get(key);
  if (cached !== undefined) return cached;
  const champion = getChampionByIdSafe(championId);
  const typeFactor = KDA_TYPE_FACTOR[getChampionKdaType(championId, role)];
  let factor = typeFactor;
  if (champion) {
    const stats = getChampionStatsForRole(champion, role);
    const picks = stats.picks ?? 0;
    if (picks > 0 && typeof stats.kda === "number") {
      const shrink = picks / (picks + KDA_CONFIG.shrinkPicks);
      factor = shrink * (stats.kda / roleKdaMedian(role)) + (1 - shrink) * typeFactor;
    }
  }
  const result = clamp(factor, KDA_CONFIG.factorMin, KDA_CONFIG.factorMax);
  kdaFactorCache.set(key, result);
  return result;
}

// ─── Team total kills ────────────────────────────────────────────────────────
/**
 * GAME_FLOW_CONSISTENCY §2: totalul pe joc crește cu durata (rata pe minut după profil, zgomot), iar cota
 * câștigătorului vine din flow (la comeback poate avea mai puține kill-uri). Media ~13,2 pe echipă (Worlds 2026).
 */
function generateGameKills(args: {
  flow: MatchFlowLabel;
  matchProfile: MatchProfile;
  minutes: number;
  seed: string;
}): { winner: number; loser: number } {
  const config = DRAFT_THINKING_CONFIG.gameFlow;
  const totalNoise = seededNoise(`${args.seed}:kills-total`, 1) * 0.5 + 0.5;
  const shareNoise = seededNoise(`${args.seed}:kills-share`, 1) * 0.5 + 0.5;
  const total = Math.max(3, Math.round(args.minutes * config.killsPerMinute[args.matchProfile] * (1 + (totalNoise - 0.5) * 2 * config.killsNoise)));
  const [low, high] = config.winnerKillShare[args.flow];
  const winner = Math.max(2, Math.min(total, Math.round(total * (low + (high - low) * shareNoise))));
  return { winner, loser: Math.max(0, total - winner) };
}

function recalculateKda(player: PlayerGameScore) {
  if (player.deaths === 0) {
    player.kda = Math.min(
      99,
      Math.round((player.kills + player.assists) * 10) / 10
    );
    return;
  }

  player.kda =
    Math.round(((player.kills + player.assists) / player.deaths) * 10) / 10;
}

// ─── Main KDA generation ────────────────────────────────────────────────────
export function generatePlayerKDAs(args: {
  playerScores: PlayerGameScore[];
  winnerSide: "blue" | "red";
  matchProfile: MatchProfile;
  flow: MatchFlowLabel;
  minutes: number;
  seriesId: string;
  gameNumber: number;
}): void {
  const { playerScores, winnerSide, matchProfile } = args;
  const seedBase = `${args.seriesId}:g${args.gameNumber}`;
  const blueIsWinner = winnerSide === "blue";

  const gameKills = generateGameKills({ flow: args.flow, matchProfile, minutes: args.minutes, seed: seedBase });
  const blueTeamKills = blueIsWinner ? gameKills.winner : gameKills.loser;
  const redTeamKills = blueIsWinner ? gameKills.loser : gameKills.winner;

  // PLAYTEST_1_FIXES §11 — kill-urile pe evenimente (solo kill, gank, 2v2 pe bot, skirmish, teamfight). Bugetul pe
  // echipă rămâne cel de mai sus: kill-urile unei echipe = death-urile celeilalte. Se schimbă doar cine le ia și cine
  // participă, deci distribuția KP pe jucător (side lane, lupte mici, gank-uri).
  for (const player of playerScores) {
    player.kills = 0;
    player.deaths = 0;
    player.assists = 0;
    player.soloKills = 0;
  }
  const slotsBlue = buildEventSlots(playerScores.filter((player) => player.side === "blue"), `${seedBase}:blue`);
  const slotsRed = buildEventSlots(playerScores.filter((player) => player.side === "red"), `${seedBase}:red`);
  runKillEvents({ attackers: slotsBlue, defenders: slotsRed, kills: blueTeamKills, matchProfile, seed: `${seedBase}:blue:ev` });
  runKillEvents({ attackers: slotsRed, defenders: slotsBlue, kills: redTeamKills, matchProfile, seed: `${seedBase}:red:ev` });
  for (const player of playerScores) recalculateKda(player);

  // Invariant check. This never mutates the result; it only warns if a future
  // code change somehow breaks the hard kill/death budget.
  {
    const bluePlayers = playerScores.filter((player) => player.side === "blue");
    const redPlayers = playerScores.filter((player) => player.side === "red");

    const blueKills = bluePlayers.reduce((sum, player) => sum + player.kills, 0);
    const redKills = redPlayers.reduce((sum, player) => sum + player.kills, 0);
    const blueDeaths = bluePlayers.reduce(
      (sum, player) => sum + player.deaths,
      0
    );
    const redDeaths = redPlayers.reduce(
      (sum, player) => sum + player.deaths,
      0
    );

    if (blueKills !== redDeaths || redKills !== blueDeaths) {
      console.warn("[KDA invariant failed]", {
        blueKills,
        redDeaths,
        redKills,
        blueDeaths,
        seriesId: args.seriesId,
        gameNumber: args.gameNumber,
      });
    }
  }
}

// ─── PLAYTEST_1_FIXES §11: evenimentele de kill ──────────────────────────────

type EventSlot = {
  player: PlayerGameScore;
  role: Role;
  /** Cine ia kill-ul dintre participanți (rol × notă × campion × zgomot, ca înainte). */
  killWeight: number;
  /** Cine moare dintre victime (rol × notă inversă × campion × zgomot, ca înainte). */
  deathWeight: number;
  /** Cât de des intră în lupte (assist-uri): rol × campion × notă; side-laner / weakside: mai rar. */
  fightRate: number;
  /** Cât de des ia un solo kill (linie câștigată, side-laner). */
  soloWeight: number;
};
type EventSlots = Partial<Record<Role, EventSlot>>;

const EV = () => KDA_CONFIG.events;

/** u ∈ [0, 1), determinist pe cheie. */
const unit = (key: string) => seededNoise(key, 1) * 0.5 + 0.5;

function pickWeighted<T>(items: readonly T[], weights: readonly number[], u: number): T | undefined {
  const total = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
  if (!items.length || total <= 0) return items[0];
  let target = u * total;
  for (let i = 0; i < items.length; i += 1) {
    target -= Math.max(0, weights[i]);
    if (target < 0) return items[i];
  }
  return items[items.length - 1];
}

/** Un top / adc care stă singur pe linie: weakside_ready sau un campion cu cerere mică (≤ weaksideMax). */
function isLoneLaner(player: PlayerGameScore, role: Role): boolean {
  if (role !== "top" && role !== "adc") return false;
  const profile = getPlayerByIdSafe(player.playerId);
  if (getActiveTrait(profile, "weakside_ready")) return true;
  return getResourceDemand(player.championId, role) <= DRAFT_THINKING_CONFIG.attributes.weaksideMax;
}

function buildEventSlots(players: PlayerGameScore[], seed: string): EventSlots {
  const E = EV();
  const assignments = Object.fromEntries(players.map((player) => [player.role, player.championId])) as Partial<Record<Role, string>>;
  const ids = players.map((player) => player.championId);
  // Identitatea side-lane (1-3-1): side-laner-ul (sideLanePressure ≥ 4) ia mai multe solo kill-uri și intră rar în lupte.
  const sideLaneTeam = ids.length >= 5 && readCompIdentity(ids, assignments).dominant === "side-lane";
  const slots: EventSlots = {};
  for (const player of players) {
    const role = player.role as Role;
    const profile = ROLE_PROFILE[role] ?? ROLE_PROFILE.mid;
    const scoreNorm = clamp((player.score - KDA_CONFIG.scoreFloor) / 6, 0, 1);
    const factor = getChampionKdaFactor(player.championId, role);
    const champion = getChampionByIdSafe(player.championId);
    const sideLaner = sideLaneTeam && champion ? isSideLaner(champion, role) : false;
    const lone = isLoneLaner(player, role);
    const key = `${seed}:${role}:${player.playerId}`;
    slots[role] = {
      player,
      role,
      killWeight: profile.killWeight * E.killRole[role] * (0.65 + scoreNorm * 0.95) * Math.pow(factor, KDA_CONFIG.killExponent) * (1 + seededNoise(`${key}:kills`, 0.16)),
      deathWeight:
        profile.deathWeight * E.victimRole[role] * (0.62 + (1 - scoreNorm) * 1.05) * Math.pow(factor, -KDA_CONFIG.deathExponent) *
        (1 + seededNoise(`${key}:deaths`, 0.16)) * (lone ? E.loneDeathFactor : 1),
      fightRate: clamp(
        (E.fightRate[role] + (scoreNorm - 0.5) * E.fightScoreSwing + seededNoise(`${key}:fight`, E.fightNoise)) *
          Math.pow(factor, KDA_CONFIG.assistExponent) * (lone ? E.loneFightFactor : 1) * (sideLaner ? E.sideLanerFightFactor : 1),
        0.05,
        0.98,
      ),
      soloWeight:
        E.soloRole[role] * Math.pow(clamp(player.laneScore / 5, 0.3, 2), E.soloLaneExponent) * (0.6 + scoreNorm * 0.8) *
        (sideLaner ? E.sideLanerSoloFactor : 1),
    };
  }
  return slots;
}

const LANE_ROLES: Record<"top" | "mid" | "bot", Role[]> = { top: ["top"], mid: ["mid"], bot: ["adc", "support"] };

/** Victima: dintre `roles` ale apărătorilor (încă nefolosite în eveniment), după deathWeight. */
function pickVictim(defenders: EventSlots, roles: readonly Role[], used: Set<Role>, u: number): EventSlot | undefined {
  const pool = roles.map((role) => defenders[role]).filter((slot): slot is EventSlot => Boolean(slot) && !used.has(slot!.role));
  const fallback = (Object.values(defenders) as EventSlot[]).filter((slot) => !used.has(slot.role));
  const list = pool.length ? pool : fallback.length ? fallback : (Object.values(defenders) as EventSlot[]);
  return pickWeighted(list, list.map((slot) => slot.deathWeight), u);
}

/** Jungle side (topside / botside): unde merg gank-urile. */
function gankLaneWeights(jungler: EventSlot | undefined): Record<"top" | "mid" | "bot", number> {
  const E = EV();
  const weights = { ...E.gankLane };
  const profile = getPlayerByIdSafe(jungler?.player.playerId ?? null);
  const side = getActiveTrait(profile, "topside_jungler") ? "top" : getActiveTrait(profile, "botside_jungler") ? "bot" : null;
  if (side === "top") { weights.top *= E.gankSideBoost; weights.mid *= E.gankSideBoost; weights.bot /= E.gankSideBoost; }
  if (side === "bot") { weights.bot *= E.gankSideBoost; weights.top /= E.gankSideBoost; }
  return weights;
}

function runKillEvents(args: { attackers: EventSlots; defenders: EventSlots; kills: number; matchProfile: MatchProfile; seed: string }) {
  const E = EV();
  const attackers = Object.values(args.attackers) as EventSlot[];
  if (!attackers.length || !Object.values(args.defenders).length) return;
  const earlyShare = E.earlyShare[args.matchProfile] ?? E.earlyShare.standard;
  let remaining = Math.max(0, Math.floor(args.kills));
  for (let index = 0; remaining > 0 && index < 200; index += 1) {
    const r = (key: string) => unit(`${args.seed}:${index}:${key}`);
    const early = r("phase") < earlyShare;
    const type = early
      ? pickWeighted(["solo", "gank", "bot"] as const, [E.earlyMix.solo, E.earlyMix.gank, E.earlyMix.bot], r("type"))!
      : pickWeighted(["skirmish", "teamfight"] as const, [E.lateMix.skirmish, E.lateMix.teamfight], r("type"))!;

    let participants: EventSlot[] = [];
    let victimRoles: readonly Role[] = ["top", "jungle", "mid", "adc", "support"];
    let count = 1;
    if (type === "solo") {
      const laner = pickWeighted(attackers, attackers.map((slot) => slot.soloWeight), r("solo"));
      if (!laner) continue;
      participants = [laner];
      victimRoles = laner.role === "support" ? ["adc", "support"] : laner.role === "adc" ? ["adc", "support"] : [laner.role];
    } else if (type === "gank") {
      const jungler = args.attackers.jungle;
      const lanes = gankLaneWeights(jungler);
      const lane = pickWeighted(["top", "mid", "bot"] as const, [lanes.top, lanes.mid, lanes.bot], r("lane"))!;
      const laners = LANE_ROLES[lane].map((role) => args.attackers[role]).filter((slot): slot is EventSlot => Boolean(slot));
      const botHelp = lane === "bot" ? laners.filter((slot) => slot.role === "adc" || r(`gank-sup`) < E.gankSupportJoin) : laners;
      participants = [...(jungler ? [jungler] : []), ...botHelp];
      victimRoles = LANE_ROLES[lane];
      count = r("gank-count") < E.gankDoubleKill && lane === "bot" ? 2 : 1;
    } else if (type === "bot") {
      const adc = args.attackers.adc;
      const support = args.attackers.support;
      participants = [adc, r("bot-sup") < E.botSupportJoin ? support : undefined].filter((slot): slot is EventSlot => Boolean(slot));
      if (!participants.length) participants = attackers.slice(0, 1);
      victimRoles = ["adc", "support"];
      count = r("bot-count") < E.botDoubleKill ? 2 : 1;
    } else if (type === "skirmish") {
      const jungler = args.attackers.jungle;
      const others = attackers.filter((slot) => slot !== jungler);
      participants = jungler ? [jungler] : [];
      // 2 (sau 3 fără jungler) aliați după fightRate, fără repetare
      const pool = [...others];
      while (participants.length < 3 && pool.length) {
        const chosen = pickWeighted(pool, pool.map((slot) => slot.fightRate), r(`sk-${participants.length}`))!;
        participants.push(chosen);
        pool.splice(pool.indexOf(chosen), 1);
      }
      count = r("sk-count") < E.skirmishDoubleKill ? 2 : 1;
    } else {
      participants = attackers.filter((slot) => r(`tf-${slot.role}`) < slot.fightRate);
      // Un teamfight are cel puțin 3 participanți: completăm cu cei mai probabili.
      const rest = attackers.filter((slot) => !participants.includes(slot)).sort((a, b) => b.fightRate - a.fightRate);
      while (participants.length < 3 && rest.length) participants.push(rest.shift()!);
      count = 1 + Math.floor(r("tf-count") * E.teamfightMaxKills);
    }
    if (!participants.length) continue;
    count = Math.max(1, Math.min(count, remaining));

    const usedVictims = new Set<Role>();
    for (let k = 0; k < count; k += 1) {
      const killer = pickWeighted(participants, participants.map((slot) => slot.killWeight), r(`killer-${k}`))!;
      const victim = pickVictim(args.defenders, victimRoles, usedVictims, r(`victim-${k}`));
      if (!victim) break;
      usedVictims.add(victim.role);
      killer.player.kills += 1;
      if (type === "solo") killer.player.soloKills = (killer.player.soloKills ?? 0) + 1;
      victim.player.deaths += 1;
      const assistChance = E.assistChance[type];
      for (const helper of participants) {
        if (helper !== killer && r(`assist-${k}-${helper.role}`) < assistChance) helper.player.assists += 1;
      }
      remaining -= 1;
    }
  }
}

// ─── Game length generation ─────────────────────────────────────────────────
/**
 * GAME_FLOW_CONSISTENCY §1: durata din felul în care a decurs jocul (`flow`), cu o corecție mică după profilul
 * compozițiilor și zgomot pe serie / joc. Doar afișare: se calculează după câștigător și după note.
 */
export function generateGameLengthMinutes(args: {
  flow: MatchFlowLabel;
  matchProfile: MatchProfile;
  seriesId: string;
  gameNumber: number;
}): number {
  const config = DRAFT_THINKING_CONFIG.gameFlow;
  const rng =
    seededNoise(`${args.seriesId}:g${args.gameNumber}:gamelength`, 1) * 0.5 +
    0.5;
  const center = config.lengthCenter[args.flow] + config.lengthProfileShift[args.matchProfile];
  return clamp(center + (rng - 0.5) * 2 * config.lengthNoise, config.lengthMin, config.lengthMax);
}

export function formatGameLength(totalMinutes: number): string {
  const minutes = Math.floor(totalMinutes);
  const seconds = Math.floor((totalMinutes - minutes) * 60);
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

// ─── PLAYTEST_1_FIXES §2.3: nota din statistica vizibilă ─────────────────────
/** Cota tipică de kill-uri a rolului (killWeight normalizat pe cele 5 roluri). */
const ROLE_KILL_SHARE = (() => {
  const total = Object.values(ROLE_PROFILE).reduce((sum, profile) => sum + profile.killWeight, 0);
  return Object.fromEntries(Object.entries(ROLE_PROFILE).map(([role, profile]) => [role, profile.killWeight / total])) as Record<Role, number>;
})();
const CARRY_ROLES: ReadonlySet<Role> = new Set<Role>(["top", "mid", "adc"]);

/**
 * statlineScore pe 0–10, relativ la rol, din K / D / A-ul generat: KDA față de KDA-ul tipic al rolului (log2),
 * KP față de KP-ul tipic, la carry-uri cota de kill-uri, plus ± câștigul.
 */
export function computeStatlineScore(player: Pick<PlayerGameScore, "role" | "kills" | "deaths" | "assists">, teamKills: number, isWinner: boolean): number {
  const R = KDA_CONFIG.rating;
  const role = player.role as Role;
  const kda = (player.kills + player.assists) / Math.max(1, player.deaths);
  const kdaTerm = clamp(Math.log2(Math.max(0.01, kda) / R.roleKda[role]), -2, 2);
  const kp = teamKills > 0 ? (player.kills + player.assists) / teamKills : R.roleKp[role];
  const kpTerm = clamp((kp - R.roleKp[role]) / R.kpScale, -1, 1);
  const killShare = teamKills > 0 ? player.kills / teamKills : ROLE_KILL_SHARE[role];
  const killShareTerm = CARRY_ROLES.has(role) ? clamp((killShare - ROLE_KILL_SHARE[role]) / R.killShareScale, -1, 1) : 0;
  return clamp(
    R.base + R.kdaWeight * kdaTerm + R.kpWeight * kpTerm + R.killShareWeight * killShareTerm + (isWinner ? R.winSwing : -R.winSwing),
    0,
    10,
  );
}
