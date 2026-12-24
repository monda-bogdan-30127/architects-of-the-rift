// ─── utils/championMasteryUtils.ts ──────────────────────────────────────────
//
// Game logic: grade resolution, draft weights, sim multipliers, pool building.
// No UI / display concerns — those live in championMasteryDisplay.ts.
//
// ─────────────────────────────────────────────────────────────────────────────

import type {
  ChampionMasteryGrade,
  ResolvedChampionMastery,
} from "../types/championMastery";
import { championMasteryOverrides } from "../data/championMasteryOverrides";
import type { Player } from "../types/player";
import { registerTraitGradeProvider } from "./playerTraitDerivation";

// ─── Constants ───────────────────────────────────────────────────────────────

const MASTERY_MULTIPLIERS: Record<ChampionMasteryGrade, number> = {
  SS: 1.35,
  S:  1.20,
  A:  1.10,
  B:  1.00,
  C:  0.82,
  D:  0.65,
  F:  0.00,
};

const GRADE_COMFORT_SCORES: Record<ChampionMasteryGrade, number> = {
  SS: 10.0,
  S:   9.25,
  A:   8.5,
  B:   7.0,
  C:   5.5,
  D:   3.5,
  F:   0.0,
};

export const GRADE_RANK: Record<ChampionMasteryGrade, number> = {
  SS: 6, S: 5, A: 4, B: 3, C: 2, D: 1, F: 0,
};

export const getMasteryMultiplier = (grade: ChampionMasteryGrade): number =>
  MASTERY_MULTIPLIERS[grade];

export const gradeToComfortScore = (grade: ChampionMasteryGrade): number =>
  GRADE_COMFORT_SCORES[grade];

// ─── Meta dampening ──────────────────────────────────────────────────────────

/**
 * Returns a 0.6-1.0 multiplier that dampens mastery effects on off-meta champs.
 *
 * A SS on Aurelion Sol (off-meta, metaPriority ~3) effectively becomes ~0.84x
 * instead of full 1.35x. Faker on a nerfed champion still matters, but less.
 *
 * Curve:
 *   metaPriority 10 → 1.00 (no dampening, full mastery effect)
 *   metaPriority  7 → 0.88
 *   metaPriority  5 → 0.80 (median)
 *   metaPriority  3 → 0.72
 *   metaPriority  0 → 0.60 (heavy dampening, mostly unplayable in current meta)
 *
 * Apply this to draft scoring bonuses ONLY. Sim multiplier and variance are
 * NOT dampened — execution skill on a champion doesn't change with patches.
 */
export const getMetaDampeningFactor = (metaPriority: number): number => {
  const normalized = Math.max(0, Math.min(10, metaPriority)) / 10;
  return 0.6 + 0.4 * normalized;
};

// ─── LEAGUE_EDITOR §C.2: jucătorii creați ────────────────────────────────────

/**
 * Gradele alese în Player Creator intră în același tabel ca ale jucătorilor reali (id-urile `custom-…` nu se suprapun),
 * fără plafonarea după OVR. `null` le scoate.
 */
export function registerCustomMasteries(playerId: string, grades: Record<string, ChampionMasteryGrade> | null) {
  if (!playerId.startsWith("custom-")) throw new Error(`registerCustomMasteries: ${playerId} nu e un jucător creat`);
  if (grades) championMasteryOverrides[playerId] = { ...grades };
  else delete championMasteryOverrides[playerId];
}

// ─── Override detection ──────────────────────────────────────────────────────

export const hasMasteryOverride = (playerId: string): boolean =>
  Object.prototype.hasOwnProperty.call(championMasteryOverrides, playerId)
    && Object.keys(championMasteryOverrides[playerId] ?? {}).length > 0;

// ─── Grade resolution ────────────────────────────────────────────────────────

export const getChampionGrade = (
  player: Player,
  champion: string,
): ChampionMasteryGrade => {
  const overrides = championMasteryOverrides[player.id];

  if (overrides && Object.keys(overrides).length > 0) {
    return overrides[champion] ?? "F";
  }

  if (player.bestChampions.includes(champion)) return "A";
  if (player.comfortChampions?.includes(champion)) return "B";
  if (player.championPool?.includes(champion)) return "B";
  return "F";
};

// ─── Pool resolution ─────────────────────────────────────────────────────────

export const getResolvedChampionPool = (
  player: Player,
): ResolvedChampionMastery[] => {
  const overrides = championMasteryOverrides[player.id];
  let entries: ResolvedChampionMastery[];

  if (overrides && Object.keys(overrides).length > 0) {
    entries = Object.entries(overrides)
      .filter(([, grade]) => grade !== "F")
      .map(([champion, grade]) => ({
        champion,
        grade,
        multiplier: getMasteryMultiplier(grade),
      }));
  } else {
    const seen = new Set<string>();
    const fallbackPool: { champion: string; grade: ChampionMasteryGrade }[] = [];

    for (const c of player.bestChampions) {
      if (seen.has(c)) continue;
      seen.add(c);
      fallbackPool.push({ champion: c, grade: "A" });
    }
    for (const c of player.comfortChampions ?? []) {
      if (seen.has(c)) continue;
      seen.add(c);
      fallbackPool.push({ champion: c, grade: "B" });
    }
    for (const c of player.championPool ?? []) {
      if (seen.has(c)) continue;
      seen.add(c);
      fallbackPool.push({ champion: c, grade: "B" });
    }

    entries = fallbackPool.map(({ champion, grade }) => ({
      champion,
      grade,
      multiplier: getMasteryMultiplier(grade),
    }));
  }

  return entries.sort((a, b) => b.multiplier - a.multiplier);
};

// ─── Draft scoring ───────────────────────────────────────────────────────────

export const getMasteryContinuousBonus = (
  grade: ChampionMasteryGrade,
): number => {
  if (grade === "F") return -8.0;
  return (MASTERY_MULTIPLIERS[grade] - 1.0) * 10;
};

export const getBanPressureScore = (
  player: Player,
  champion: string,
): number => {
  const grade = getChampionGrade(player, champion);
  switch (grade) {
    case "SS": return 1.00;
    case "S":  return 0.65;
    case "A":  return 0.30;
    case "B":  return 0.10;
    default:   return 0.00;
  }
};
// PLAYER_TRAITS §7.2: signature_player se derivă din grade-uri. Grade-urile depind de `players` (prin
// championMasteryOverrides), deci trait-urile se recalculează abia aici, după ce ambele module sunt încărcate.
registerTraitGradeProvider(getChampionGrade, getMasteryMultiplier);
