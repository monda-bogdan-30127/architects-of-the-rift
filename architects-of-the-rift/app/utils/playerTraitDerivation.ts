// PLAYER_TRAITS §1.3 / §7.2 — derivarea trait-urilor (manual din playerProfileOverrides, altfel derivate, relativ la rol).
// Modul separat de playerTraitUtils și FĂRĂ import de `players`: players.ts îl cheamă la încărcare (assignPlayerTraits),
// iar playerTraitUtils importă players; dacă derivarea ar sta în playerTraitUtils, o pagină care încarcă întâi
// playerTraitUtils (ex. TeamFitPanel) ar porni players.ts înainte ca derivarea să fie inițializată (TDZ).

import { championsById } from "@/app/data/champions";
import type { Role } from "@/app/types/champion";
import type { Player, PlayerHiddenTraits, PlayerPlaystyleProfile } from "@/app/types/player";
import type { ChampionMasteryGrade } from "@/app/types/championMastery";
import { derivePlayerAdaptationProfile } from "@/app/draft-engine/playerProfileSystem";
import { playerPoolStats } from "@/app/data/playerPoolStats";
import {
  ACTIVE_TRAIT_FAMILIES,
  MAX_PLAYER_TRAITS,
  MAX_TRAITS_PER_FAMILY,
  PLAYER_TRAIT_INFO,
  isTraitAllowedOnRole,
  type PlayerTrait,
  type PlayerTraitFamily,
  type PlayerTraitId,
} from "@/app/types/playerTraits";

// used by scripts/trait-inventory.ts (via playerTraitUtils)
/**
 * PLAYER_TRAITS §1.3 — derivarea familiei Resources, relativă la rol: pragurile absolute descriau rolul, nu
 * jucătorul (aproape toți ADC-ii erau Resource Hog, aproape toți junglerii Weakside Ready). Pentru fiecare rol se
 * sortează după `resourceScore` (TRAITS_FROM_POOL §2: 0.6 × poolPct + 0.4 × usagePct, vezi `resourceBreakdowns`);
 * la resource_hog, în plus, `greed ≥ 50`. `carryResourceUsage` de pe jucător nu se schimbă.
 * weakside_ready / enabler nu au filtru: `styleFlex` / `utilityComfort` sunt corelate cu cererea mică de resurse,
 * deci orice filtru pe ele îi tăia tocmai pe cei căutați.
 * `share` = fracția din rol peste (high) / sub (low) prag. Intensity 2: treimea de sus a celor care au primit
 * trait-ul pe rol, după cât de departe sunt de prag. resource_hog la jungle e doar manual: greed-ul mare al
 * junglerilor descrie stilul, nu cererea de gold.
 */
export const TRAIT_DERIVATION = {
  resource_hog: {
    direction: "high",
    share: { top: 0.2, mid: 0.3, adc: 0.35 } as Partial<Record<Role, number>>,
    filter: (source: TraitSource) => source.hiddenTraits.greed >= 50,
    filterLabel: "greed ≥ 50",
  },
  weakside_ready: {
    direction: "low",
    share: { top: 0.25, adc: 0.15 } as Partial<Record<Role, number>>,
    filter: () => true,
    filterLabel: "fără filtru",
  },
  enabler: {
    direction: "low",
    share: { jungle: 0.25, mid: 0.15 } as Partial<Record<Role, number>>,
    filter: () => true,
    filterLabel: "fără filtru",
  },
} as const;


/** Cel mult atâtea trait-uri derivate dintr-o familie (manualele pot trece peste). */
// Macro: shotcaller / follower (se exclud) și partea hărții (jungleri) pot sta împreună.
export const MAX_DERIVED_PER_FAMILY: Partial<Record<PlayerTraitFamily, number>> = { draft: 1, macro: 2 };

/**
 * Ordinea familiilor la rezolvare (cel mult MAX_PLAYER_TRAITS): o familie mai nouă nu scoate un trait derivat dintr-o
 * familie mai veche. Așa, adăugarea unei familii inactive nu schimbă trait-urile active (fingerprint identic).
 */
const FAMILY_ORDER: PlayerTraitFamily[] = ["resources", "draft", "macro", "mental"];

/** Fracția celor cu trait-ul (pe rol) care primesc intensity 2. */
const TRAIT_STRONG_SHARE = 1 / 3;

type ManualTraitInput = { id: PlayerTraitId; intensity?: 1 | 2 };
export type TraitOverride = { traits?: ManualTraitInput[]; noDerivedTraits?: PlayerTraitId[]; fallbackTrait?: PlayerTraitId };

type TraitSource = { id: string; role: Role; playstyle: PlayerPlaystyleProfile; hiddenTraits: PlayerHiddenTraits };

// ─── Faza 2: Draft & Series (§7.2) ───────────────────────────────────────────

type RoleContext = {
  inRole: Player[];
  /** Percentila (0..1, rang în rol) a unei valori a jucătorului printre jucătorii de pe rol. */
  pct: (player: Player, value: (entry: Player) => number) => number;
  /** TRAITS_FROM_POOL §2: scorul de resurse al jucătorului (0..1), față de rol. */
  resourceScore: (player: Player) => number;
  /** TRAITS_FROM_POOL §4: mediana rolului pentru ponderea primilor 3 campioni (jucătorii cu meciuri); null = fără date. */
  top3Median: number | null;
};

type DraftTraitRule = {
  /** Ținta în rol (fracție), totală (manualele se scad din cotă); pe rol, unde diferă între roluri. */
  share: number | Partial<Record<Role, number>>;
  /** Scorul după care se aleg primii din rol (mai mare = mai potrivit); null = nu se poate calcula. */
  metric: (player: Player, context: RoleContext) => number | null;
  label: string;
};

const primaryOf = (player: Player) => player.advancedProfile.primary;
const playstyleOf = (player: Player) => player.advancedProfile.playstyle;
const matchupLearning = (player: Player) => derivePlayerAdaptationProfile(player).matchupLearning;
const blindMinusCounter = (player: Player) => primaryOf(player).blindPickStrength - primaryOf(player).counterPickStrength;

/** Percentila prin rang în rol (0 = cel mai mic, 1 = cel mai mare). */
function rolePercentile(inRole: Player[], player: Player, value: (entry: Player) => number): number {
  if (inRole.length <= 1) return 0.5;
  const own = value(player);
  const below = inRole.filter((entry) => value(entry) < own).length;
  const equal = inRole.filter((entry) => value(entry) === own).length;
  return (below + (equal - 1) / 2) / (inRole.length - 1);
}

type MasteryFns = { grade: (player: Player, championId: string) => ChampionMasteryGrade; multiplier: (grade: ChampionMasteryGrade) => number };
let masteryFns: MasteryFns | null = null;
let lastAssignment: { list: Player[]; overrides: Record<string, TraitOverride | undefined> } | null = null;
let lastReferenceAssignment: { newcomers: Player[]; reference: Player[]; overrides: Record<string, TraitOverride | undefined> } | null = null;

/** Concentrarea pool-ului: media multiplicatorului de mastery pe primii 2 campioni minus media pe primii 8. */
export function signatureConcentration(player: Player): number | null {
  if (!masteryFns) return null;
  const { grade, multiplier } = masteryFns;
  const values = Object.keys(championsById).map((championId) => multiplier(grade(player, championId))).sort((a, b) => b - a);
  const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / Math.max(1, list.length);
  return mean(values.slice(0, 2)) - mean(values.slice(0, 8));
}

// ─── TRAITS_FROM_POOL §2 / §4: pool-ul din meciurile reale (playerPoolStats) și din note ─────────────

/** Sub atâtea meciuri, pool-ul se citește din note (§2). */
export const POOL_MIN_GAMES = 40;
/** §4: `versatile` se derivă doar cu atâtea meciuri. */
export const VERSATILE_MIN_GAMES = 100;
/** §2: ponderile notelor în media cererii de resurse, când nu sunt destule meciuri (D / F nu contează). */
const POOL_GRADE_WEIGHTS: Partial<Record<ChampionMasteryGrade, number>> = { SS: 5, S: 4, A: 3, B: 1.5, C: 0.5 };
/** Ca `getResourceDemand` (championResource.ts), fără importul lui (draftThinkingConfig): lipsa valorii = 3. */
const demandOf = (championId: string, role: Role) => championsById[championId]?.roleData[role]?.resourceDemand ?? 3;

const poolEntries = (player: Player): [string, number][] => Object.entries(playerPoolStats[player.id] ?? {});

/**
 * TRAITS_FROM_POOL §10.1: fără date în playerPoolStats (jucătorii creați, agenții liberi fără meciuri), signature_player
 * nu se derivă și nu e trait de rezervă: doar manual (CUSTOMIZE). Se blochează la alocare, nu în metrică, ca
 * percentilele celorlalți să nu se miște.
 */
const isDerivationBlocked = (player: Player, id: PlayerTraitId) => id === "signature_player" && !playerPoolStats[player.id];
export const poolGameCount = (player: Player) => poolEntries(player).reduce((sum, [, games]) => sum + games, 0);

/** Media `resourceDemand`, ponderată cu meciurile; null sub POOL_MIN_GAMES. */
function gamesDemandMean(player: Player): number | null {
  const entries = poolEntries(player);
  const total = entries.reduce((sum, [, games]) => sum + games, 0);
  if (total < POOL_MIN_GAMES) return null;
  return entries.reduce((sum, [championId, games]) => sum + games * demandOf(championId, player.role), 0) / total;
}

/** Media `resourceDemand` pe campionii rolului, ponderată cu notele (SS 5 … C 0.5); null fără note. */
function gradeDemandMean(player: Player): number | null {
  if (!masteryFns) return null;
  let weight = 0;
  let sum = 0;
  for (const champion of Object.values(championsById)) {
    if (!champion.roles.includes(player.role)) continue;
    const w = POOL_GRADE_WEIGHTS[masteryFns.grade(player, champion.id)] ?? 0;
    weight += w;
    sum += w * demandOf(champion.id, player.role);
  }
  return weight > 0 ? sum / weight : null;
}

/** §4: ponderea primilor 3 campioni în meciuri; null sub POOL_MIN_GAMES. */
export function top3Share(player: Player): number | null {
  const games = poolEntries(player).map(([, count]) => count).sort((a, b) => b - a);
  const total = games.reduce((sum, count) => sum + count, 0);
  return total < POOL_MIN_GAMES ? null : (games[0] + (games[1] ?? 0) + (games[2] ?? 0)) / total;
}

/** §4: numărul efectiv de campioni, 1 / Σ(share²); null sub VERSATILE_MIN_GAMES. */
export function effectiveChampionCount(player: Player): number | null {
  const games = poolEntries(player).map(([, count]) => count);
  const total = games.reduce((sum, count) => sum + count, 0);
  if (total < VERSATILE_MIN_GAMES) return null;
  return 1 / games.reduce((sum, count) => sum + (count / total) ** 2, 0);
}

const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Percentila lui `own` în `values`: `self` = valoarea e a unui jucător din listă (rang), altfel ca inserată în ea. */
function percentileIn(values: number[], own: number, self: boolean): number {
  if (!self) return outsidePercentile(values, own);
  if (values.length <= 1) return 0.5;
  const below = values.filter((value) => value < own).length;
  const equal = values.filter((value) => value === own).length;
  return (below + (equal - 1) / 2) / (values.length - 1);
}

export type ResourceBreakdown = {
  /** Percentila pe rol a cererii medii de resurse din pool (0.5 fără date). */
  poolPct: number;
  /** Percentila pe rol a lui `carryResourceUsage`. */
  usagePct: number;
  /** 0.6 × poolPct + 0.4 × usagePct. */
  resourceScore: number;
  /** De unde vine poolPct: meciuri (≥ POOL_MIN_GAMES), note sau nimic. */
  poolSource: "games" | "grades" | "none";
  games: number;
  /** Media cererii de resurse (din meciuri sau din note), pentru raport. */
  poolMean: number | null;
};

/**
 * TRAITS_FROM_POOL §2 — scorul de resurse al jucătorilor `targets`, față de jucătorii de pe rol din `reference`
 * (un jucător din referință se compară cu ceilalți; unul din afară, ca inserat în ea, ca agenții liberi).
 * poolPct: cu cel puțin POOL_MIN_GAMES meciuri, percentila mediei ponderate cu meciurile printre jucătorii de pe rol
 * care au și ei meciuri; altfel percentila mediei ponderate cu notele printre mediile din note ale rolului; fără
 * niciuna, 0.5.
 */
function resourceBreakdowns(reference: Player[], targets: Player[]): Map<string, ResourceBreakdown> {
  const result = new Map<string, ResourceBreakdown>();
  const byRole = new Map<Role, Player[]>();
  for (const player of reference) byRole.set(player.role, [...(byRole.get(player.role) ?? []), player]);
  const cache = new Map<Role, { members: Set<Player>; games: Map<Player, number>; grades: Map<Player, number>; usage: number[] }>();
  const roleData = (role: Role) => {
    let data = cache.get(role);
    if (!data) {
      const inRole = byRole.get(role) ?? [];
      const games = new Map<Player, number>();
      const grades = new Map<Player, number>();
      for (const player of inRole) {
        const fromGames = gamesDemandMean(player);
        if (fromGames !== null) games.set(player, fromGames);
        const fromGrades = gradeDemandMean(player);
        if (fromGrades !== null) grades.set(player, fromGrades);
      }
      data = { members: new Set(inRole), games, grades, usage: inRole.map((player) => player.advancedProfile.playstyle.carryResourceUsage) };
      cache.set(role, data);
    }
    return data;
  };
  for (const player of targets) {
    const data = roleData(player.role);
    const self = data.members.has(player);
    const fromGames = self ? data.games.get(player) ?? null : gamesDemandMean(player);
    const fromGrades = self ? data.grades.get(player) ?? null : gradeDemandMean(player);
    let poolPct = 0.5;
    let poolSource: ResourceBreakdown["poolSource"] = "none";
    let poolMean: number | null = null;
    if (fromGames !== null && data.games.size > (self ? 1 : 0)) {
      poolPct = percentileIn([...data.games.values()], fromGames, self);
      poolSource = "games";
      poolMean = fromGames;
    } else if (fromGrades !== null && data.grades.size > (self ? 1 : 0)) {
      poolPct = percentileIn([...data.grades.values()], fromGrades, self);
      poolSource = "grades";
      poolMean = fromGrades;
    }
    const usagePct = percentileIn(data.usage, player.advancedProfile.playstyle.carryResourceUsage, self);
    result.set(player.id, { poolPct, usagePct, resourceScore: 0.6 * poolPct + 0.4 * usagePct, poolSource, games: poolGameCount(player), poolMean });
  }
  return result;
}

/** Contextul de rol pentru metricile greedy; `outsider` = un jucător nou, plasat față de `inRole` (nu face parte din el). */
function roleContext(inRole: Player[], resource: ReadonlyMap<string, ResourceBreakdown>, outsider?: Player): RoleContext {
  return {
    inRole,
    pct: (player, value) => (player === outsider ? outsidePercentile(inRole.map(value), value(player)) : rolePercentile(inRole, player, value)),
    resourceScore: (player) => resource.get(player.id)?.resourceScore ?? 0.5,
    top3Median: median(inRole.map(top3Share).filter((value): value is number => value !== null)),
  };
}

// used by scripts/trait-inventory.ts (via playerTraitUtils)
/**
 * PLAYER_TRAITS §7.2 — derivarea familiei Draft & Series, relativă la rol: pe fiecare rol, primii `share` după scor.
 *   blind_safe / counter_specialist: clasament după blindPickStrength − counterPickStrength (capetele opuse);
 *   signature_player: concentrarea pool-ului (top 2 vs top 8, multiplicatorul de mastery); cu meciuri (TRAITS_FROM_POOL
 *     §4), doar dacă ponderea primilor 3 campioni e peste mediana rolului;
 *   needs_setup (TRAITS_FROM_POOL §3): percentila setupDependence, doar la un carry (resourceScore ≥ 0.5);
 *   self_sufficient: percentila mechanics minus percentila setupDependence (neschimbat);
 *   versatile (TRAITS_FROM_POOL §4): numărul efectiv de campioni din meciuri (≥ VERSATILE_MIN_GAMES);
 *   matchup_resilient / lane_dominator: percentile compuse.
 */
export const DRAFT_TRAIT_DERIVATION: Partial<Record<PlayerTraitId, DraftTraitRule>> = {
  blind_safe: {
    share: 0.08,
    metric: (player) => blindMinusCounter(player),
    label: "sus în rol la blindPickStrength − counterPickStrength",
  },
  counter_specialist: {
    share: 0.08,
    metric: (player) => -blindMinusCounter(player),
    label: "jos în rol la blindPickStrength − counterPickStrength",
  },
  signature_player: {
    share: 0.07,
    metric: (player, { top3Median }) => {
      const share = top3Share(player);
      if (share !== null && top3Median !== null && share <= top3Median) return null;
      return signatureConcentration(player);
    },
    label: `concentrarea pool-ului: multiplicatorul mediu pe primii 2 minus pe primii 8; cu ≥ ${POOL_MIN_GAMES} de meciuri, ponderea primilor 3 campioni peste mediana rolului`,
  },
  needs_setup: {
    share: 0.06,
    metric: (player, { pct, resourceScore }) => (resourceScore(player) >= 0.5 ? pct(player, (entry) => playstyleOf(entry).setupDependence) : null),
    label: "percentila setupDependence în rol, doar cu resourceScore ≥ 0.5 (un carry care depinde de echipă)",
  },
  self_sufficient: {
    share: 0.06,
    metric: (player, { pct }) => pct(player, (entry) => primaryOf(entry).mechanics) - pct(player, (entry) => playstyleOf(entry).setupDependence),
    label: "percentila mechanics minus percentila setupDependence în rol",
  },
  series_adapter: {
    share: 0.07,
    metric: (player) => matchupLearning(player),
    label: "matchupLearning sus în rol",
  },
  fast_starter: {
    share: 0.06,
    metric: (player, { pct }) =>
      pct(player, (entry) => primaryOf(entry).currentForm) + pct(player, (entry) => primaryOf(entry).aggression) - pct(player, matchupLearning),
    label: "percentile currentForm + aggression − matchupLearning",
  },
  matchup_resilient: {
    share: 0.06,
    metric: (player, { pct }) =>
      pct(player, (entry) => primaryOf(entry).consistency) + pct(player, (entry) => primaryOf(entry).discipline) - pct(player, (entry) => primaryOf(entry).aggression),
    label: "percentile consistency + discipline − aggression",
  },
  lane_dominator: {
    share: 0.06,
    metric: (player, { pct }) => pct(player, (entry) => primaryOf(entry).laning) + pct(player, (entry) => primaryOf(entry).aggression),
    label: "percentile laning + aggression",
  },
  versatile: {
    share: 0.08,
    metric: (player) => effectiveChampionCount(player),
    label: `numărul efectiv de campioni, 1 / Σ(share²), din meciuri (≥ ${VERSATILE_MIN_GAMES})`,
  },
};

// ─── PLAYTEST_1_FIXES §4.4: roaming_support (familia Resources, doar support) ─────────────

/** Nivelul general: media statisticilor primare (roam-ul brut se corelează 0,88 cu el). */
const primaryLevel = (player: Player) => {
  const values = Object.values(primaryOf(player)) as number[];
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
};

/**
 * Rezidual față de nivel (ca needs_setup): media percentilelor playmakingIntent și roamBias în rol minus percentila
 * nivelului general. Fără rezidual, trait-ul ajungea practic la cei mai buni supporți. mapPlay nu se folosește:
 * phaseProfile există doar la câțiva jucători.
 */
const ROAM_TRAIT_DERIVATION: Partial<Record<PlayerTraitId, DraftTraitRule>> = {
  roaming_support: {
    share: { support: 0.25 },
    metric: (player, { pct }) =>
      (pct(player, (entry) => playstyleOf(entry).playmakingIntent) + pct(player, (entry) => playstyleOf(entry).roamBias)) / 2 -
      pct(player, primaryLevel),
    label: "media percentilelor playmakingIntent + roamBias minus percentila nivelului general (media primary), în rol",
  },
};

// ─── Faza 3: Macro (§8.2) ────────────────────────────────────────────────────

const hiddenOf = (player: Player) => player.advancedProfile.hiddenTraits;

// used by scripts/trait-inventory.ts (via playerTraitUtils)
/**
 * PLAYER_TRAITS §8.2 — derivarea familiei Macro.
 *
 * shotcaller: un lider pe echipa de ORIGINE (teamId). Pe fiecare echipă, jucătorul cu leadership + communication cel
 *   mai mare primește trait-ul (dacă echipa n-are deja un shotcaller manual). Intensity 2: treimea de sus a
 *   shotcallerilor după leadership + communication. Pragurile absolute din spec (leadership ≥ 80, communication ≥ 70)
 *   dădeau doar 2 shotcalleri în ligă, iar percentila în rol îi alegea pe cei mai buni jucători (leadership corelează
 *   0,74 cu nivelul): GEN, T1, G2 și BLG aveau câte 5, iar 23 de echipe niciunul.
 *   Trait-ul rămâne pe jucător și dacă ajunge în altă echipă, deci într-un roster construit de user pot apărea
 *   2 shotcalleri sau niciunul. E intenționat (Team Fit avertizează). Free agents n-au echipă de origine: fără trait.
 * follower: relativ la rol, cu alocarea greedy din faza 2: percentila discipline minus percentila leadership în rol
 *   (execută, nu conduce), doar cu communication peste percentila 25 a rolului (comunică bine apelurile).
 * topside_jungler / botside_jungler: tot din echipa de origine (PlayerTendencies nu are un semnal de parte a
 *   hărții). Junglerul joacă pentru resource_hog-ul echipei: hog pe top / mid → topside, pe ADC → botside. Cu hogs pe
 *   ambele părți (top / mid și ADC), junglerul joacă flexibil: fără trait. Fără hog, fără trait. Doar intensity 1.
 */
export const MACRO_TRAIT_DERIVATION: Partial<Record<PlayerTraitId, DraftTraitRule>> = {
  follower: {
    share: 0.2,
    metric: (player, { pct }) =>
      pct(player, (entry) => hiddenOf(entry).communication) < 0.25
        ? null
        : pct(player, (entry) => primaryOf(entry).discipline) - pct(player, (entry) => hiddenOf(entry).leadership),
    label: "percentila discipline minus percentila leadership în rol, cu communication peste percentila 25 a rolului",
  },
};

// used by scripts/trait-inventory.ts (via playerTraitUtils)
export const SHOTCALLER_DERIVATION_LABEL = "un lider pe echipa de origine: leadership + communication maxim (intensity 2: treimea de sus)";
// used by scripts/trait-inventory.ts (via playerTraitUtils)
export const JUNGLE_SIDE_DERIVATION_LABEL =
"partea resource_hog-ului din echipa de origine (top / mid → topside, ADC → botside; hogs pe ambele părți → fără trait)";

const FREE_AGENT_TEAM = "free-agent";
const leaderScore = (player: Player) => hiddenOf(player).leadership + hiddenOf(player).communication;

/** Echipele de origine: teamId → jucători (fără free agents). Fiecare echipă are un singur jucător pe rol. */
function originTeams(list: Player[]) {
  const byTeam = new Map<string, Player[]>();
  for (const player of list) {
    if (!player.teamId || player.teamId === FREE_AGENT_TEAM) continue;
    byTeam.set(player.teamId, [...(byTeam.get(player.teamId) ?? []), player]);
  }
  return byTeam;
}

/** §8.2 — un shotcaller derivat pe echipa de origine. */
function deriveTeamShotcallers(
  list: Player[],
  overrides: Record<string, TraitOverride | undefined>,
  result: Map<string, { trait: PlayerTrait; score: number }[]>,
) {
  const manualIds = (player: Player) => (overrides[player.id]?.traits ?? []).map((entry) => entry.id);
  const chosen: Player[] = [];
  for (const members of originTeams(list).values()) {
    if (members.some((player) => manualIds(player).includes("shotcaller"))) continue;
    const eligible = members
      .filter((player) => !manualIds(player).includes("follower") && !(overrides[player.id]?.noDerivedTraits ?? []).includes("shotcaller"))
      .sort((a, b) => leaderScore(b) - leaderScore(a) || hiddenOf(b).leadership - hiddenOf(a).leadership || a.id.localeCompare(b.id));
    if (eligible[0]) chosen.push(eligible[0]);
  }
  chosen.sort((a, b) => leaderScore(b) - leaderScore(a) || a.id.localeCompare(b.id));
  const strong = Math.ceil(chosen.length * TRAIT_STRONG_SHARE);
  chosen.forEach((player, index) => {
    const current = result.get(player.id) ?? [];
    // Scorul contează doar pentru ordinea în familie la rezolvare: shotcaller înaintea părții hărții (scor 0).
    current.push({ trait: { id: "shotcaller", intensity: index < strong ? 2 : 1, source: "derived" }, score: 1 });
    result.set(player.id, current);
  });
}

/** §8.2 — partea hărții a junglerului, după resource_hog-ul (trait-urile deja rezolvate) din echipa de origine. */
function deriveJungleSide(list: Player[]): Map<string, PlayerTraitId> {
  const sides = new Map<string, PlayerTraitId>();
  for (const members of originTeams(list).values()) {
    const jungler = members.find((player) => player.role === "jungle");
    if (!jungler) continue;
    const hogs = members
      .filter((player) => player.role === "top" || player.role === "mid" || player.role === "adc")
      .filter((player) => player.traits.some((trait) => trait.id === "resource_hog"));
    const bot = hogs.some((player) => player.role === "adc");
    const top = hogs.some((player) => player.role !== "adc");
    // Hogs pe ambele părți (top / mid și ADC): junglerul joacă flexibil între ei, fără trait de parte a hărții.
    if (bot !== top) sides.set(jungler.id, bot ? "botside_jungler" : "topside_jungler");
  }
  return sides;
}

/**
 * Grade-urile vin din `championMasteryUtils`, care depinde (prin `championMasteryOverrides`) de `players`: nu le
 * putem citi cât se încarcă `players.ts`. `championMasteryUtils` își înregistrează funcțiile aici după ce s-a
 * încărcat, iar trait-urile ligii se recalculează o dată, cu `signature_player`.
 */
export function registerTraitGradeProvider(grade: MasteryFns["grade"], multiplier: MasteryFns["multiplier"]) {
  masteryFns = { grade, multiplier };
  if (lastAssignment) assignPlayerTraits(lastAssignment.list, lastAssignment.overrides);
  if (lastReferenceAssignment) {
    const { newcomers, reference, overrides } = lastReferenceAssignment;
    assignPlayerTraitsAgainstReference(newcomers, reference, overrides);
  }
}

/**
 * Un singur trait derivat din familie pe jucător (Draft, Macro), alocat greedy după scor: pe fiecare rol se sortează toate
 * perechile (jucător, trait) după scorul de derivare (percentila metricii trait-ului în rol: cât de distinctiv e
 * jucătorul pe acel trait), descrescător, și se atribuie în ordine. O pereche intră doar dacă trait-ul mai are loc în
 * cotă, jucătorul n-are încă un trait Draft derivat și trait-ul e compatibil cu cel de resurse și cu cele manuale.
 * Ordinea din listă nu contează.
 */
function deriveGreedyTraits(
  rules: Partial<Record<PlayerTraitId, DraftTraitRule>>,
  list: Player[],
  manual: ReadonlyMap<string, readonly PlayerTraitId[]>,
  result: Map<string, { trait: PlayerTrait; score: number }[]>,
  resource: ReadonlyMap<string, ResourceBreakdown>,
) {
  const conflicts = (player: Player, id: PlayerTraitId) => {
    const others = [...(manual.get(player.id) ?? []), ...(result.get(player.id) ?? []).map((entry) => entry.trait.id)];
    return others.includes(id) || others.some((other) => PLAYER_TRAIT_INFO[id].excludes.includes(other) || PLAYER_TRAIT_INFO[other]?.excludes.includes(id));
  };
  for (const role of ["top", "jungle", "mid", "adc", "support"] as Role[]) {
    const inRole = list.filter((player) => player.role === role);
    const context = roleContext(inRole, resource);
    const quota = new Map<PlayerTraitId, number>();
    const pairs: { player: Player; id: PlayerTraitId; score: number }[] = [];
    for (const [id, rule] of Object.entries(rules) as [PlayerTraitId, DraftTraitRule][]) {
      if (!isTraitAllowedOnRole(id, role)) continue;
      const share = typeof rule.share === "number" ? rule.share : rule.share[role] ?? 0;
      const manualCount = inRole.filter((player) => (manual.get(player.id) ?? []).includes(id)).length;
      quota.set(id, Math.max(0, Math.ceil(share * inRole.length) - manualCount));
      const values = new Map(inRole.map((player) => [player.id, rule.metric(player, context)]));
      const valid = inRole.filter((player) => values.get(player.id) !== null);
      for (const player of valid) {
        pairs.push({ player, id, score: rolePercentile(valid, player, (entry) => values.get(entry.id) as number) });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    const assigned = new Set<string>();
    const taken = new Map<PlayerTraitId, { player: Player; score: number }[]>();
    for (const pair of pairs) {
      const list = taken.get(pair.id) ?? [];
      if (list.length >= (quota.get(pair.id) ?? 0) || assigned.has(pair.player.id) || conflicts(pair.player, pair.id) || isDerivationBlocked(pair.player, pair.id)) continue;
      list.push({ player: pair.player, score: pair.score });
      taken.set(pair.id, list);
      assigned.add(pair.player.id);
    }
    for (const [id, entries] of taken) {
      const strong = Math.ceil(entries.length * TRAIT_STRONG_SHARE);
      entries.forEach(({ player, score }, index) => {
        const current = result.get(player.id) ?? [];
        current.push({ trait: { id, intensity: index < strong ? 2 : 1, source: "derived" }, score });
        result.set(player.id, current);
      });
    }
  }
}

/**
 * Trait-urile derivate pentru toată liga (playerId → trait-uri, cu scorul de derivare = distanța de prag).
 * Ținta pe rol (`share`) e totală: cota derivată = ținta − jucătorii setați manual cu trait-ul pe acel rol, iar
 * jucătorii cu un trait manual din aceeași familie nu mai intră în derivare.
 */
function deriveLeagueTraits(
  list: Player[],
  manual: ReadonlyMap<string, readonly PlayerTraitId[]>,
  resource: ReadonlyMap<string, ResourceBreakdown>,
): Map<string, { trait: PlayerTrait; score: number }[]> {
  const result = new Map<string, { trait: PlayerTrait; score: number }[]>();
  const sources = list.map(traitSourceOf);
  const value = (source: TraitSource) => resource.get(source.id)?.resourceScore ?? 0.5;
  for (const [id, rule] of Object.entries(TRAIT_DERIVATION) as [PlayerTraitId, (typeof TRAIT_DERIVATION)[keyof typeof TRAIT_DERIVATION]][]) {
    const family = PLAYER_TRAIT_INFO[id].family;
    for (const [role, share] of Object.entries(rule.share) as [Role, number][]) {
      const inRole = sources.filter((source) => source.role === role);
      const manualIds = (source: TraitSource) => manual.get(source.id) ?? [];
      const manualCount = inRole.filter((source) => manualIds(source).includes(id)).length;
      const quota = Math.max(0, Math.ceil(share * inRole.length) - manualCount);
      const ranked = inRole
        .filter((source) => !manualIds(source).some((other) => PLAYER_TRAIT_INFO[other]?.family === family))
        .sort((a, b) => (rule.direction === "high" ? value(b) - value(a) : value(a) - value(b)) || a.id.localeCompare(b.id))
        .slice(0, quota);
      const threshold = ranked.length ? value(ranked[ranked.length - 1]) : 0;
      const recipients = ranked
        .map((source) => ({ source, score: rule.direction === "high" ? value(source) - threshold : threshold - value(source) }))
        .filter((entry) => rule.filter(entry.source))
        .sort((a, b) => b.score - a.score);
      const strong = Math.ceil(recipients.length * TRAIT_STRONG_SHARE);
      recipients.forEach((entry, index) => {
        const list = result.get(entry.source.id) ?? [];
        list.push({ trait: { id, intensity: index < strong ? 2 : 1, source: "derived" }, score: entry.score });
        result.set(entry.source.id, list);
      });
    }
  }
  return result;
}

/**
 * Trait-urile finale: cele manuale întâi, apoi cele derivate (după scorul de derivare) care nu sunt blocate
 * (`noDerivedTraits`). Cel mult MAX_TRAITS_PER_FAMILY din aceeași familie, fără excluderi reciproce, doar pe rolurile
 * permise, cel mult MAX_PLAYER_TRAITS. Se păstrează și trait-urile familiilor inactive (pentru inventar); UI-ul și
 * efectele le filtrează cu `isActiveTrait`. Un trait manual pe un rol nepermis e ignorat și raportat de validare.
 */
function resolvePlayerTraits(
  role: Role,
  derived: { trait: PlayerTrait; score: number }[],
  override?: TraitOverride,
): PlayerTrait[] {
  const result: PlayerTrait[] = [];
  const families = new Map<PlayerTraitFamily, number>();
  const add = (trait: PlayerTrait) => {
    const info = PLAYER_TRAIT_INFO[trait.id];
    if (!info || !isTraitAllowedOnRole(trait.id, role) || result.length >= MAX_PLAYER_TRAITS) return;
    if ((families.get(info.family) ?? 0) >= MAX_TRAITS_PER_FAMILY || result.some((entry) => entry.id === trait.id)) return;
    // Cel mult un trait derivat din familia Draft (vedetele adunau trait-uri corelate cu nivelul general).
    const derivedInFamily = result.filter((entry) => entry.source === "derived" && PLAYER_TRAIT_INFO[entry.id].family === info.family).length;
    if (trait.source === "derived" && derivedInFamily >= (MAX_DERIVED_PER_FAMILY[info.family] ?? MAX_TRAITS_PER_FAMILY)) return;
    if (result.some((entry) => info.excludes.includes(entry.id) || PLAYER_TRAIT_INFO[entry.id].excludes.includes(trait.id))) return;
    families.set(info.family, (families.get(info.family) ?? 0) + 1);
    result.push(trait);
  };
  for (const manual of override?.traits ?? []) add({ id: manual.id, intensity: manual.intensity ?? 1, source: "manual" });
  const blocked = new Set(override?.noDerivedTraits ?? []);
  // Pe familii, în ordinea fazelor (Resources întâi, ca până acum), apoi după scorul de derivare.
  const familyRank = (id: PlayerTraitId) => FAMILY_ORDER.indexOf(PLAYER_TRAIT_INFO[id].family);
  const ordered = [...derived].sort((a, b) => familyRank(a.trait.id) - familyRank(b.trait.id) || b.score - a.score);
  for (const entry of ordered) {
    if (!blocked.has(entry.trait.id)) add(entry.trait);
  }
  return result;
}

const manualTraitIds = (overrides: Record<string, TraitOverride | undefined>) =>
  new Map(Object.entries(overrides).map(([playerId, override]) => [playerId, (override?.traits ?? []).map((entry) => entry.id)] as const));

const traitSourceOf = (player: Player): TraitSource => ({
  id: player.id,
  role: player.role,
  playstyle: player.advancedProfile.playstyle,
  hiddenTraits: player.advancedProfile.hiddenTraits,
});

/** Trait-urile derivate ale ligii (înainte de rezolvare), cu scorul de derivare. Nu modifică jucătorii. */
function deriveLeagueTraitMap(list: Player[], overrides: Record<string, TraitOverride | undefined>) {
  const manual = manualTraitIds(overrides);
  const resource = resourceBreakdowns(list, list);
  const derived = deriveLeagueTraits(list, manual, resource);
  deriveGreedyTraits(ROAM_TRAIT_DERIVATION, list, manual, derived, resource);
  deriveGreedyTraits(DRAFT_TRAIT_DERIVATION, list, manual, derived, resource);
  deriveTeamShotcallers(list, overrides, derived);
  deriveGreedyTraits(MACRO_TRAIT_DERIVATION, list, manual, derived, resource);
  return { derived, resource };
}

// ─── TRAITS_FROM_POOL §5: cel puțin un trait ─────────────────────────────────

/** Nu se dau niciodată ca rezervă: țin de echipă (shotcaller, partea hărții) sau ar lipi un defect (needs_setup). */
const FALLBACK_EXCLUDED: readonly PlayerTraitId[] = ["needs_setup", "shotcaller", "topside_jungler", "botside_jungler"];

const hasActiveTrait = (player: Player) => player.traits.some((trait) => ACTIVE_TRAIT_FAMILIES.includes(PLAYER_TRAIT_INFO[trait.id].family));

/**
 * Scorul de rezervă al fiecărui trait derivabil pe rolul jucătorului: percentila lui pe rol la metrica trait-ului
 * (Resources: percentila resourceScore, inversată la weakside_ready / enabler, cu filtrul trait-ului). `inRole` =
 * jucătorii de pe rol din referință; jucătorul poate fi din ea sau din afară.
 */
function fallbackCandidates(player: Player, inRole: Player[], resource: ReadonlyMap<string, ResourceBreakdown>): { id: PlayerTraitId; score: number }[] {
  const self = inRole.includes(player);
  const candidates: { id: PlayerTraitId; score: number }[] = [];
  const scores = inRole.map((entry) => resource.get(entry.id)?.resourceScore ?? 0.5);
  const own = resource.get(player.id)?.resourceScore ?? 0.5;
  for (const [id, rule] of Object.entries(TRAIT_DERIVATION) as [PlayerTraitId, (typeof TRAIT_DERIVATION)[keyof typeof TRAIT_DERIVATION]][]) {
    if (!(player.role in rule.share) || !rule.filter(traitSourceOf(player))) continue;
    const pct = percentileIn(scores, own, self);
    candidates.push({ id, score: rule.direction === "high" ? pct : 1 - pct });
  }
  const referenceContext = roleContext(inRole, resource);
  const ownContext = self ? referenceContext : roleContext(inRole, resource, player);
  for (const rules of [ROAM_TRAIT_DERIVATION, DRAFT_TRAIT_DERIVATION, MACRO_TRAIT_DERIVATION]) {
    for (const [id, rule] of Object.entries(rules) as [PlayerTraitId, DraftTraitRule][]) {
      if (!isTraitAllowedOnRole(id, player.role)) continue;
      const metric = rule.metric(player, ownContext);
      if (metric === null) continue;
      const values = inRole.map((entry) => rule.metric(entry, referenceContext)).filter((value): value is number => value !== null);
      candidates.push({ id, score: percentileIn(values, metric, self) });
    }
  }
  return candidates.filter((entry) => !FALLBACK_EXCLUDED.includes(entry.id));
}

/**
 * §5 — cine n-are niciun trait activ după derivare primește unul de rezervă: `fallbackTrait` din override, altfel
 * trait-ul cu percentila cea mai mare pe rol. Intensity 1, `source: "fallback"`; nu consumă din cote și nu mută
 * trait-urile altora (se dă la final). Respectă rolurile și `noDerivedTraits`.
 */
function assignFallbackTrait(player: Player, inRole: Player[], resource: ReadonlyMap<string, ResourceBreakdown>, override?: TraitOverride) {
  if (hasActiveTrait(player)) return;
  const blocked = new Set(override?.noDerivedTraits ?? []);
  const allowed = (id: PlayerTraitId) =>
    Boolean(PLAYER_TRAIT_INFO[id]) &&
    isTraitAllowedOnRole(id, player.role) &&
    !blocked.has(id) &&
    !isDerivationBlocked(player, id) &&
    !player.traits.some((trait) => trait.id === id || PLAYER_TRAIT_INFO[id].excludes.includes(trait.id) || PLAYER_TRAIT_INFO[trait.id].excludes.includes(id));
  let id: PlayerTraitId | undefined = override?.fallbackTrait && allowed(override.fallbackTrait) ? override.fallbackTrait : undefined;
  if (!id) {
    id = fallbackCandidates(player, inRole, resource)
      .filter((entry) => allowed(entry.id))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))[0]?.id;
  }
  if (id && player.traits.length < MAX_PLAYER_TRAITS) player.traits = [...player.traits, { id, intensity: 1, source: "fallback" }];
}

/** Atribuie trait-urile întregii ligi (după ce toți jucătorii există: pragurile sunt percentile pe rol). */
export function assignPlayerTraits(list: Player[], overrides: Record<string, TraitOverride | undefined>) {
  lastAssignment = { list, overrides };
  const { derived, resource } = deriveLeagueTraitMap(list, overrides);
  for (const player of list) player.traits = resolvePlayerTraits(player.role, derived.get(player.id) ?? [], overrides[player.id]);
  // Partea hărții depinde de resource_hog-ul final (manual sau derivat) al echipei: a doua trecere, doar pe jungleri.
  for (const [junglerId, side] of deriveJungleSide(list)) {
    const player = list.find((entry) => entry.id === junglerId)!;
    const current = [...(derived.get(junglerId) ?? []), { trait: { id: side, intensity: 1 as const, source: "derived" as const }, score: 0 }];
    player.traits = resolvePlayerTraits(player.role, current, overrides[junglerId]);
  }
  for (const player of list) assignFallbackTrait(player, list.filter((entry) => entry.role === player.role), resource, overrides[player.id]);
}

// ─── NEW_PLAYERS_2027 §4: jucători noi plasați față de o listă de referință ─────────────

/** Percentila unei valori față de o listă din care jucătorul nu face parte (ca și cum ar fi inserat în ea). */
function outsidePercentile(values: number[], own: number): number {
  if (!values.length) return 0.5;
  const below = values.filter((value) => value < own).length;
  const equal = values.filter((value) => value === own).length;
  return (below + equal / 2) / values.length;
}

/** Pragurile referinței, pe rol și trait: scorul celui mai slab care a primit trait-ul (și al celui mai slab cu intensity 2). */
function referenceBars(reference: Player[], derived: Map<string, { trait: PlayerTrait; score: number }[]>) {
  const bars = new Map<string, { min: number; minStrong: number | null; sample: { player: Player; score: number } }>();
  for (const player of reference) {
    for (const { trait, score } of derived.get(player.id) ?? []) {
      const key = `${player.role}|${trait.id}`;
      const bar = bars.get(key) ?? { min: Infinity, minStrong: null, sample: { player, score } };
      bar.min = Math.min(bar.min, score);
      if (trait.intensity === 2) bar.minStrong = Math.min(bar.minStrong ?? Infinity, score);
      bars.set(key, bar);
    }
  }
  return bars;
}

/**
 * NEW_PLAYERS_2027 §4 — trait-urile jucătorilor noi, fără să miște pragurile referinței: pentru fiecare trait derivabil,
 * scorul jucătorului nou se calculează ca și cum ar fi în `reference` (percentilele lui față de jucătorii de pe rol din
 * referință; la Resources, distanța față de pragul referinței). Primește trait-ul dacă scorul e cel puțin cât al celui
 * mai slab jucător din referință care l-a primit; intensity 2 dacă ajunge la cel mai slab cu intensity 2. Limitele
 * rămân (un trait pe familie greedy, excluderile, `resolvePlayerTraits`). Shotcaller și partea hărții nu se dau: țin de
 * echipa de origine, iar jucătorii noi sunt agenți liberi. Trait-urile referinței nu se schimbă.
 */
export function assignPlayerTraitsAgainstReference(
  newcomers: Player[],
  reference: Player[],
  overrides: Record<string, TraitOverride | undefined>,
  /** LEAGUE_EDITOR §C.4: false = o atribuire de probă (formularul Player Creator), care nu se reface la schimbarea gradelor. */
  remember = true,
) {
  if (remember) lastReferenceAssignment = { newcomers, reference, overrides };
  const manual = manualTraitIds(overrides);
  const { derived, resource: referenceResource } = deriveLeagueTraitMap(reference, overrides);
  const bars = referenceBars(reference, derived);
  const intensityFor = (bar: { minStrong: number | null }, score: number): 1 | 2 => (bar.minStrong !== null && score >= bar.minStrong ? 2 : 1);

  for (const newcomer of newcomers) {
    const result: { trait: PlayerTrait; score: number }[] = [];
    const own = manual.get(newcomer.id) ?? [];
    const inRole = reference.filter((player) => player.role === newcomer.role);

    // Resources: aceeași direcție și același filtru; pragul referinței se reconstituie dintr-un primitor (scor = distanța).
    // TRAITS_FROM_POOL §2: pe resourceScore, cu percentilele jucătorului nou față de referință.
    const source = traitSourceOf(newcomer);
    const resource = new Map([...referenceResource, ...resourceBreakdowns(reference, [newcomer])]);
    const valueOf = (player: Player) => resource.get(player.id)?.resourceScore ?? 0.5;
    for (const [id, rule] of Object.entries(TRAIT_DERIVATION) as [PlayerTraitId, (typeof TRAIT_DERIVATION)[keyof typeof TRAIT_DERIVATION]][]) {
      const bar = bars.get(`${newcomer.role}|${id}`);
      if (!bar || own.some((other) => PLAYER_TRAIT_INFO[other]?.family === PLAYER_TRAIT_INFO[id].family)) continue;
      const high = rule.direction === "high";
      const threshold = high ? valueOf(bar.sample.player) - bar.sample.score : valueOf(bar.sample.player) + bar.sample.score;
      const score = high ? valueOf(newcomer) - threshold : threshold - valueOf(newcomer);
      if (score >= bar.min && rule.filter(source)) result.push({ trait: { id, intensity: intensityFor(bar, score), source: "derived" }, score });
    }

    // Familiile greedy (în ordinea din assignPlayerTraits): cel mult un trait pe set, cel cu scorul cel mai mare.
    for (const rules of [ROAM_TRAIT_DERIVATION, DRAFT_TRAIT_DERIVATION, MACRO_TRAIT_DERIVATION]) {
      const referenceContext = roleContext(inRole, resource);
      const newcomerContext = roleContext(inRole, resource, newcomer);
      const candidates: { id: PlayerTraitId; score: number }[] = [];
      for (const [id, rule] of Object.entries(rules) as [PlayerTraitId, DraftTraitRule][]) {
        const bar = bars.get(`${newcomer.role}|${id}`);
        if (!bar || !isTraitAllowedOnRole(id, newcomer.role) || isDerivationBlocked(newcomer, id)) continue;
        const metric = rule.metric(newcomer, newcomerContext);
        if (metric === null) continue;
        const values = inRole.map((player) => rule.metric(player, referenceContext)).filter((value): value is number => value !== null);
        const score = outsidePercentile(values, metric);
        if (score >= bar.min) candidates.push({ id, score });
      }
      const taken = [...own, ...result.map((entry) => entry.trait.id)];
      const pick = candidates
        .sort((a, b) => b.score - a.score)
        .find(({ id }) => !taken.includes(id) && !taken.some((other) => PLAYER_TRAIT_INFO[id].excludes.includes(other) || PLAYER_TRAIT_INFO[other]?.excludes.includes(id)));
      if (pick) result.push({ trait: { id: pick.id, intensity: intensityFor(bars.get(`${newcomer.role}|${pick.id}`)!, pick.score), source: "derived" }, score: pick.score });
    }

    newcomer.traits = resolvePlayerTraits(newcomer.role, result, overrides[newcomer.id]);
    assignFallbackTrait(newcomer, inRole, resource, overrides[newcomer.id]);
  }
}

/**
 * TRAITS_FROM_POOL §8 (inventarul): poolPct, usagePct, resourceScore și sursa lor, pentru jucătorii din `targets`, față de
 * jucătorii din `reference` (cei din referință se compară între ei, ceilalți ca inserați în ea).
 */
export function getResourceBreakdowns(reference: Player[], targets: Player[]): Map<string, ResourceBreakdown> {
  return resourceBreakdowns(reference, targets);
}

/** §1.1 — override-uri invalide: trait pe un rol nepermis, trait-uri care se exclud, id-uri necunoscute. */
export function validatePlayerTraitOverrides(
  list: Pick<Player, "id" | "role" | "name">[],
  overrides: Record<string, TraitOverride | undefined>,
): string[] {
  const errors: string[] = [];
  const byId = new Map(list.map((player) => [player.id, player]));
  for (const [playerId, override] of Object.entries(overrides)) {
    if (!override?.traits?.length && !override?.noDerivedTraits?.length && !override?.fallbackTrait) continue;
    const player = byId.get(playerId);
    if (!player) {
      errors.push(`${playerId}: override de trait-uri pentru un jucător inexistent`);
      continue;
    }
    const ids = override.traits?.map((entry) => entry.id) ?? [];
    for (const id of [...ids, ...(override.noDerivedTraits ?? [])]) {
      if (!PLAYER_TRAIT_INFO[id]) errors.push(`${playerId}: trait necunoscut "${id}"`);
    }
    const fallback = override.fallbackTrait;
    if (fallback) {
      if (!PLAYER_TRAIT_INFO[fallback]) errors.push(`${playerId}: fallbackTrait necunoscut "${fallback}"`);
      else if (!isTraitAllowedOnRole(fallback, player.role)) errors.push(`${playerId}: fallbackTrait ${fallback} nu poate exista pe ${player.role}`);
      else if (FALLBACK_EXCLUDED.includes(fallback)) errors.push(`${playerId}: ${fallback} nu poate fi trait de rezervă`);
    }
    for (const id of ids) {
      if (PLAYER_TRAIT_INFO[id] && !isTraitAllowedOnRole(id, player.role)) errors.push(`${playerId}: ${id} nu poate exista pe ${player.role}`);
      if (PLAYER_TRAIT_INFO[id]?.excludes.some((other) => ids.includes(other))) errors.push(`${playerId}: ${id} se exclude cu alt trait manual`);
    }
  }
  return errors;
}
