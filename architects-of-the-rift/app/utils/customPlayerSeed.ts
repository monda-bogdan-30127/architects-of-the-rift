// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.2 — drumul invers pentru jucătorii creați: seed-ul (6 valori) care, prin
// `createAdvancedProfile` și `deriveLegacyStats` (aceleași funcții ca la jucătorii reali), dă stats-urile cerute.
// Căutare numerică: coordinate descent pe cele 6 valori, cu pași tot mai mici, plus câteva reporniri. Substats-urile
// au podeaua 35 (`clamp` din players.ts), deci valorile mici nu se pot atinge: se întoarce ce s-a obținut.

import { CUSTOM_PROFILE_FLOOR, createAdvancedProfile, deriveLegacyStats, type PrimaryAdjustments } from "@/app/data/players";
import type { Role } from "@/app/types/champion";
import type { PlayerPrimaryStats, PlayerSeed, PlayerStats } from "@/app/types/player";

export const SEED_KEYS = ["execution", "mapSense", "combat", "resilience", "stability", "gameRead"] as const;
export const STAT_KEYS = ["mec", "mac", "tfg", "clt", "con", "iq"] as const;

const SEED_MIN = 0;
const SEED_MAX = 12;
const STEPS = [1, 0.5, 0.25, 0.1, 0.05, 0.02, 0.01];

export const statsForSeed = (role: Role, seed: PlayerSeed, pool: string[]): PlayerStats =>
  deriveLegacyStats(createAdvancedProfile(role, seed, pool));

const loss = (stats: PlayerStats, target: PlayerStats) =>
  STAT_KEYS.reduce((sum, key) => {
    const diff = Math.abs(stats[key] - target[key]);
    return sum + diff * diff + (diff > 1 ? 1000 : 0); // în afara toleranței ±1: mult mai scump
  }, 0);

export const maxStatError = (stats: PlayerStats, target: PlayerStats) => Math.max(...STAT_KEYS.map((key) => Math.abs(stats[key] - target[key])));

const round2 = (value: number) => Math.round(value * 100) / 100;

function descend(role: Role, pool: string[], target: PlayerStats, start: PlayerSeed) {
  let seed = { ...start };
  let best = loss(statsForSeed(role, seed, pool), target);
  for (const step of STEPS) {
    for (let guard = 0; guard < 400; guard += 1) {
      let improved = false;
      for (const key of SEED_KEYS) {
        for (const direction of [1, -1]) {
          const value = round2(Math.max(SEED_MIN, Math.min(SEED_MAX, seed[key] + direction * step)));
          if (value === seed[key]) continue;
          const candidate = { ...seed, [key]: value };
          const candidateLoss = loss(statsForSeed(role, candidate, pool), target);
          if (candidateLoss < best) {
            seed = candidate;
            best = candidateLoss;
            improved = true;
          }
        }
      }
      if (!improved || best === 0) break;
    }
    if (best === 0) break;
  }
  return { seed, loss: best };
}

/** (JᵀJ + λI) x = Jᵀr, prin eliminare Gauss (6×6). */
function solveDamped(J: number[][], r: number[], lambda: number): number[] {
  const n = SEED_KEYS.length;
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => J.reduce((sum, row) => sum + row[i] * row[j], 0) + (i === j ? lambda : 0)));
  const b = Array.from({ length: n }, (_, i) => J.reduce((sum, row, k) => sum + row[i] * r[k], 0));
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
    [A[col], A[pivot]] = [A[pivot], A[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    if (Math.abs(A[col][col]) < 1e-9) continue;
    for (let row = col + 1; row < n; row += 1) {
      const factor = A[row][col] / A[col][col];
      for (let k = col; k < n; k += 1) A[row][k] -= factor * A[col][k];
      b[row] -= factor * b[col];
    }
  }
  const x = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    if (Math.abs(A[row][row]) < 1e-9) continue;
    x[row] = (b[row] - A[row].slice(row + 1).reduce((sum, value, k) => sum + value * x[row + 1 + k], 0)) / A[row][row];
  }
  return x;
}

const statVector = (stats: PlayerStats) => STAT_KEYS.map((key) => stats[key]);
const clampSeed = (value: number) => round2(Math.max(SEED_MIN, Math.min(SEED_MAX, value)));

/** Pași Gauss–Newton amortizați, cu jacobianul numeric (pas 0,3, peste rotunjiri). */
function gaussNewton(role: Role, pool: string[], target: PlayerStats, start: PlayerSeed): PlayerSeed {
  let seed = { ...start };
  const goal = statVector(target);
  for (let iteration = 0; iteration < 12; iteration += 1) {
    const current = statVector(statsForSeed(role, seed, pool));
    const residual = goal.map((value, i) => value - current[i]);
    if (residual.every((value) => Math.abs(value) <= 0.5)) break;
    const h = 0.3;
    const columns = SEED_KEYS.map((key) => {
      const up = statVector(statsForSeed(role, { ...seed, [key]: seed[key] + h }, pool));
      const down = statVector(statsForSeed(role, { ...seed, [key]: seed[key] - h }, pool));
      return up.map((value, i) => (value - down[i]) / (2 * h));
    });
    const J = STAT_KEYS.map((_, i) => SEED_KEYS.map((__, j) => columns[j][i]));
    const delta = solveDamped(J, residual, 0.05);
    seed = Object.fromEntries(SEED_KEYS.map((key, j) => [key, clampSeed(seed[key] + delta[j])])) as PlayerSeed;
  }
  return seed;
}

export type SeedSearchResult = { seed: PlayerSeed; stats: PlayerStats; maxError: number };

/** Seed-ul cel mai apropiat de stats-urile cerute (toleranța ±1 pe fiecare); `start` = seed-ul de dinainte, dacă există. */
export function searchSeed(role: Role, pool: string[], target: PlayerStats, start?: PlayerSeed): SeedSearchResult {
  const mean = STAT_KEYS.reduce((sum, key) => sum + target[key], 0) / STAT_KEYS.length / 10;
  const starts: PlayerSeed[] = [];
  if (start) starts.push(start);
  starts.push(Object.fromEntries(SEED_KEYS.map((key) => [key, round2(mean)])) as PlayerSeed);
  // Reporniri deterministe în jurul mediei (aceleași stats → același seed).
  for (const offset of [0.8, -0.8, 1.6]) starts.push(Object.fromEntries(SEED_KEYS.map((key, i) => [key, round2(Math.max(SEED_MIN, Math.min(SEED_MAX, mean + (i % 2 ? offset : -offset))))])) as PlayerSeed);

  let best: { seed: PlayerSeed; loss: number } | null = null;
  search: for (const candidate of starts) {
    for (const from of [gaussNewton(role, pool, target, candidate), candidate]) {
      const result = descend(role, pool, target, from);
      if (!best || result.loss < best.loss) best = result;
      if (best.loss < 1000) break search; // toate stats-urile în ±1
    }
  }
  const stats = statsForSeed(role, best!.seed, pool);
  return { seed: best!.seed, stats, maxError: maxStatError(stats, target) };
}

// ─── §C.2b: corecția pe valorile primare (decizia din 29 dec) ───────────────
// Peste seed-ul găsit mai sus, cea mai mică schimbare a valorilor primare (doar la jucătorii creați, limitele 10–99)
// cu care stats-urile ies pe țintă: min Σ(stat − țintă)² + λ·Σ(Δprimar)². Stats-urile sunt combinații liniare ale
// valorilor primare, deci modelul liniar e exact între limite; se rezolvă cu gradient proiectat accelerat (FISTA),
// apoi o șlefuire pe pași întregi pe funcția reală (rotunjiri, limite).

const PRIMARY_KEYS = Object.keys(createAdvancedProfile("mid", { execution: 7, mapSense: 7, combat: 7, resilience: 7, stability: 7, gameRead: 7 }, []).primary) as (keyof PlayerPrimaryStats)[];
/** Prețul corecțiilor în modelul liniar (mic: stats-urile pe țintă contează mai mult). */
const LAMBDA = 1e-6;
/** Prețul unui punct de corecție în șlefuire (mic: contează doar între soluții la fel de bune). */
const ADJUSTMENT_WEIGHT = 0.002;

export const statsForProfile = (role: Role, seed: PlayerSeed, pool: string[], adjustments: PrimaryAdjustments): PlayerStats =>
  deriveLegacyStats(createAdvancedProfile(role, seed, pool, adjustments));

export type ProfileSearchResult = SeedSearchResult & { primaryAdjustments: PrimaryAdjustments };

const compact = (values: number[]): PrimaryAdjustments =>
  Object.fromEntries(PRIMARY_KEYS.flatMap((key, i) => (values[i] ? [[key, values[i]]] : []))) as PrimaryAdjustments;

/**
 * §C.2b: seed-ul (forma profilului) și corecțiile pe valorile primare cu care stats-urile ies pe țintă (±1). Fără
 * corecții când seed-ul ajunge singur.
 */
export function searchProfile(role: Role, pool: string[], target: PlayerStats): ProfileSearchResult {
  const { seed } = searchSeed(role, pool, target);
  // Un jucător creat are mereu podeaua 10 pe valorile primare: și seed-ul singur se evaluează așa.
  const seededStats = statsForProfile(role, seed, pool, {});
  const seeded = { seed, stats: seededStats, maxError: maxStatError(seededStats, target) };
  if (seeded.maxError <= 1) return { ...seeded, primaryAdjustments: {} };
  const base = createAdvancedProfile(role, seed, pool, {}).primary;
  const lower = PRIMARY_KEYS.map((key) => CUSTOM_PROFILE_FLOOR - base[key]);
  const upper = PRIMARY_KEYS.map((key) => 99 - base[key]);
  const goal = statVector(target);
  const evaluate = (values: number[]) => statVector(statsForProfile(role, seed, pool, compact(values.map(Math.round))));

  // 1. Modelul liniar stats ≈ A·x + c (x = corecțiile), din diferențe de ±8.
  const zero = PRIMARY_KEYS.map(() => 0);
  const c0 = evaluate(zero);
  const A = STAT_KEYS.map(() => PRIMARY_KEYS.map(() => 0));
  PRIMARY_KEYS.forEach((_, j) => {
    const hi = Math.min(upper[j], 8);
    const lo = Math.max(lower[j], -8);
    if (hi - lo <= 0) return;
    const up = evaluate(zero.map((value, k) => (k === j ? hi : value)));
    const down = evaluate(zero.map((value, k) => (k === j ? lo : value)));
    STAT_KEYS.forEach((__, i) => (A[i][j] = (up[i] - down[i]) / (hi - lo)));
  });
  const lipschitz = A.reduce((sum, row) => sum + row.reduce((s2, value) => s2 + value * value, 0), 0) + LAMBDA;
  const project = (x: number[]) => x.map((value, j) => Math.max(lower[j], Math.min(upper[j], value)));
  const gradient = (x: number[]) => {
    const residual = A.map((row, i) => row.reduce((sum, value, j) => sum + value * x[j], 0) + c0[i] - goal[i]);
    return x.map((value, j) => A.reduce((sum, row, i) => sum + row[j] * residual[i], 0) + LAMBDA * value);
  };
  let x = zero.slice();
  let yPoint = x.slice();
  let momentum = 1;
  for (let iteration = 0; iteration < 1500; iteration += 1) {
    const grad = gradient(yPoint);
    const next = project(yPoint.map((value, j) => value - grad[j] / lipschitz));
    const nextMomentum = (1 + Math.sqrt(1 + 4 * momentum * momentum)) / 2;
    yPoint = project(next.map((value, j) => value + ((momentum - 1) / nextMomentum) * (value - x[j])));
    x = next;
    momentum = nextMomentum;
  }

  // 2. Șlefuirea pe întregi: ±1 / ±3 pe fiecare valoare primară, cât scade pierderea.
  let integers = x.map(Math.round);
  const lossOf = (candidate: number[]) => {
    const stats = evaluate(candidate);
    return goal.reduce((sum, value, i) => {
      const diff = Math.abs(stats[i] - value);
      return sum + diff * diff + (diff > 1 ? 1000 : 0);
    }, 0) + ADJUSTMENT_WEIGHT * candidate.reduce((sum, value) => sum + value * value, 0);
  };
  let best = lossOf(integers);
  for (let guard = 0; guard < 60; guard += 1) {
    let improved = false;
    for (let j = 0; j < PRIMARY_KEYS.length; j += 1) {
      for (const step of [1, -1, 3, -3]) {
        const next = integers[j] + step;
        if (next < lower[j] || next > upper[j]) continue;
        const candidate = integers.map((value, k) => (k === j ? next : value));
        const candidateLoss = lossOf(candidate);
        if (candidateLoss < best) {
          integers = candidate;
          best = candidateLoss;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }

  const primaryAdjustments = compact(integers);
  const stats = statsForProfile(role, seed, pool, primaryAdjustments);
  // Dacă corecția nu ajută (rar), rămâne doar seed-ul.
  if (maxStatError(stats, target) > seeded.maxError) return { ...seeded, primaryAdjustments: {} };
  return { seed, stats, maxError: maxStatError(stats, target), primaryAdjustments };
}
