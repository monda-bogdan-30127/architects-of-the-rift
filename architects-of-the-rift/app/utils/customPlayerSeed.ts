// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.2 — drumul invers pentru jucătorii creați: seed-ul (6 valori) care, prin
// `createAdvancedProfile` și `deriveLegacyStats` (aceleași funcții ca la jucătorii reali), dă stats-urile cerute.
// Căutare numerică: coordinate descent pe cele 6 valori, cu pași tot mai mici, plus câteva reporniri. Substats-urile
// au podeaua 35 (`clamp` din players.ts), deci valorile mici nu se pot atinge: se întoarce ce s-a obținut.

import { createAdvancedProfile, deriveLegacyStats } from "@/app/data/players";
import type { Role } from "@/app/types/champion";
import type { PlayerSeed, PlayerStats } from "@/app/types/player";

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
