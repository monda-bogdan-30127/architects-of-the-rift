// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.2b / §D.3 — jucătorii creați, fără UI. Nu intră în `npm run check` (durează).
//
//   1. Precizia căutării (seed + corecții pe valorile primare): 1000 de profiluri aleatoare 10–99, profiluri cu
//      dispersie ±10 (ținta: ≥ 95% în ±1 pe toate cele 6 stats) și extremele (toate 10, toate 99, MEC 99 cu CON 40,
//      IQ 99 cu MEC 20), pe fiecare rol. Pentru aleatoare și extreme se raportează doar procentul.
//   2. Puterea pe faze față de OVR (decizia din 29 dec, interpretarea 1): dreapta celor 200 de jucători creați
//      aleator trebuie să fie dreapta jucătorilor reali (panta ~0,1 pe punct de OVR, abaterea ≤ ±0,3 pe intervalul
//      lor de OVR). Abaterile individuale (profiluri foarte dezechilibrate) doar se raportează. În plus: stats-urile
//      jucătorilor reali, recreate în formular, dau aceeași putere (±0,3), adică corecția reproduce jucătorul.
//
//   npx tsx scripts/custom-players.ts [--quick]
import { champions } from "@/app/data/champions";
import { getBaselinePlayers } from "@/app/data/players";
import { getPhaseStrengthOf } from "@/app/draft-engine/matchSimulationUtils";
import type { Role } from "@/app/types/champion";
import type { Player, PlayerStats } from "@/app/types/player";
import { STAT_KEYS, maxStatError, searchProfile } from "@/app/utils/customPlayerSeed";
import { buildCustomPlayer, masteryPool, type CustomGrade, type CustomPlayerDefinition } from "@/app/utils/customPlayers";
import { calculateOverall } from "@/app/utils/playerUtils";

const quick = process.argv.includes("--quick");
const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const GRADE_DRAW: CustomGrade[] = ["SS", "S", "A", "A", "B", "B", "C", "D"];

let state = 20261229;
const random = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];

/** Masteries aleatoare: 4–9 campioni de pe rol, grade amestecate (ca în formular). */
function randomMasteries(role: Role): Record<string, CustomGrade> {
  const ofRole = champions.filter((champion) => champion.roles.includes(role)).map((champion) => champion.id);
  const count = 4 + Math.floor(random() * 6);
  const chosen = [...ofRole].sort(() => random() - 0.5).slice(0, count);
  return Object.fromEntries(chosen.map((id, i) => [id, i < 3 ? pick(["SS", "S", "A", "B"] as CustomGrade[]) : pick(GRADE_DRAW)]));
}

const statsOf = (values: number[]) => Object.fromEntries(STAT_KEYS.map((key, i) => [key, values[i]])) as PlayerStats;
const randomStats = () => statsOf(STAT_KEYS.map(() => 10 + Math.floor(random() * 90)));
const spreadStats = () => {
  const base = 20 + random() * 69;
  return statsOf(STAT_KEYS.map(() => Math.max(10, Math.min(99, Math.round(base + (random() - 0.5) * 20)))));
};
const EXTREMES: [string, PlayerStats][] = [
  ["toate 10", statsOf([10, 10, 10, 10, 10, 10])],
  ["toate 99", statsOf([99, 99, 99, 99, 99, 99])],
  ["MEC 99 + CON 40", { mec: 99, mac: 70, tfg: 70, clt: 70, con: 40, iq: 70 }],
  ["IQ 99 + MEC 20", { mec: 20, mac: 70, tfg: 70, clt: 70, con: 70, iq: 99 }],
];

type Case = { role: Role; masteries: Record<string, CustomGrade>; target: PlayerStats };

function define(index: number, { role, masteries, target }: Case): CustomPlayerDefinition {
  const { seed, primaryAdjustments } = searchProfile(role, masteryPool(masteries), target);
  return {
    id: `custom-check${index}`,
    name: `Check ${index}`,
    role,
    nationalities: ["RO"],
    targetStats: target,
    seed,
    primaryAdjustments,
    masteries,
    createdAt: index,
  };
}

let failed = false;
const fail = (message: string) => {
  failed = true;
  console.log(`  FAIL ${message}`);
};

// ─── 1. Precizia ─────────────────────────────────────────────────────────────
console.log("1. Precizia căutării (±1 pe toate cele 6 stats)");
let caseIndex = 0;
function accuracy(label: string, cases: Case[]) {
  const started = Date.now();
  const errors = cases.map((entry) => {
    const player = buildCustomPlayer(define(caseIndex++, entry));
    return maxStatError(player.stats, entry.target);
  });
  const within = errors.filter((error) => error <= 1).length;
  const percent = (100 * within) / cases.length;
  const sorted = [...errors].sort((a, b) => a - b);
  console.log(
    `  ${label.padEnd(26)} ${within}/${cases.length} = ${percent.toFixed(1)}%  (eroarea maximă: mediană ${sorted[Math.floor(sorted.length / 2)]}, max ${sorted.at(-1)}; ${((Date.now() - started) / cases.length).toFixed(0)} ms/profil)`,
  );
  return { percent, errors };
}

const randomCases: Case[] = Array.from({ length: quick ? 200 : 1000 }, (_, i) => {
  const role = ROLES[i % 5];
  return { role, masteries: randomMasteries(role), target: randomStats() };
});
const spreadCases: Case[] = Array.from({ length: quick ? 100 : 500 }, (_, i) => {
  const role = ROLES[i % 5];
  return { role, masteries: randomMasteries(role), target: spreadStats() };
});
accuracy("aleatoare 10–99", randomCases);
const spread = accuracy("dispersie ±10 (ținta 95%)", spreadCases);
if (spread.percent < 95) fail(`dispersie ±10: ${spread.percent.toFixed(1)}% < 95%`);
for (const [label, target] of EXTREMES) {
  const cases = ROLES.map((role) => ({ role, masteries: randomMasteries(role), target }));
  const result = accuracy(`extrem: ${label}`, cases);
  const reached = cases.map((entry) => buildCustomPlayer(define(caseIndex++, entry)).stats);
  console.log(`    ${ROLES.map((role, i) => `${role} ${STAT_KEYS.map((key) => reached[i][key]).join("/")}${result.errors[i] > 1 ? "*" : ""}`).join("  ")}`);
}

// ─── 2. Puterea pe faze față de OVR ──────────────────────────────────────────
// Puterea pe fază din simulare (`getPhaseStrengthOf`, 0–10, pe rolul jucătorului); aici: media celor 3 faze.
const phasePower = (player: Player) => {
  return (["early", "mid", "late"] as const).reduce((sum, phase) => sum + getPhaseStrengthOf(player, phase, player.role), 0) / 3;
};

function fit(points: [number, number][]) {
  const n = points.length;
  const mx = points.reduce((s, [x]) => s + x, 0) / n;
  const my = points.reduce((s, [, y]) => s + y, 0) / n;
  const sxx = points.reduce((s, [x]) => s + (x - mx) ** 2, 0);
  const sxy = points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0);
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, at: (x: number) => my + slope * (x - mx) };
}
const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(q * values.length))];

console.log("\n2. Puterea pe faze (0–10, media early/mid/late) față de OVR");
const real = (getBaselinePlayers() as Player[]).map((player) => [calculateOverall(player.stats), phasePower(player)] as [number, number]);
const line = fit(real);
const realResiduals = real.map(([x, y]) => y - line.at(x));
console.log(
  `  reali (${real.length}): panta ${line.slope.toFixed(3)}/OVR, OVR ${Math.min(...real.map(([x]) => x))}–${Math.max(...real.map(([x]) => x))}; abaterea față de dreaptă: |max| ${Math.max(...realResiduals.map(Math.abs)).toFixed(2)}, 95% în ±${quantile(realResiduals.map(Math.abs), 0.95).toFixed(2)}`,
);

const customCases: Case[] = Array.from({ length: 200 }, (_, i) => {
  const role = ROLES[i % 5];
  return { role, masteries: randomMasteries(role), target: randomStats() };
});
const custom = customCases.map((entry) => buildCustomPlayer(define(caseIndex++, entry))).map((player) => [calculateOverall(player.stats), phasePower(player)] as [number, number]);
const customLine = fit(custom);
const residuals = custom.map(([x, y]) => y - line.at(x));
const meanResidual = residuals.reduce((s, v) => s + v, 0) / residuals.length;
const within = residuals.filter((value) => Math.abs(value) <= 0.3).length;
console.log(
  `  creați (200): OVR ${Math.min(...custom.map(([x]) => x))}–${Math.max(...custom.map(([x]) => x))}, panta proprie ${customLine.slope.toFixed(3)}/OVR; față de dreapta celor reali: medie ${meanResidual.toFixed(3)}, |max| ${Math.max(...residuals.map(Math.abs)).toFixed(2)}, în ±0,3: ${within}/200`,
);
const bands = [[0, 50], [50, 65], [65, 75], [75, 85], [85, 101]];
for (const [lo, hi] of bands) {
  const inBand = custom.map((point, i) => [point, residuals[i]] as const).filter(([[x]]) => x >= lo && x < hi);
  if (!inBand.length) continue;
  const mean = inBand.reduce((s, [, r]) => s + r, 0) / inBand.length;
  console.log(`    OVR ${String(lo).padStart(2)}–${hi - 1}: ${String(inBand.length).padStart(3)} jucători, abaterea medie ${mean >= 0 ? "+" : ""}${mean.toFixed(2)}, |max| ${Math.max(...inBand.map(([, r]) => Math.abs(r))).toFixed(2)}`);
}
if (Math.abs(line.slope - 0.1) > 0.03) fail(`panta celor reali ${line.slope.toFixed(3)} nu e ~0,1`);
if (Math.abs(customLine.slope - line.slope) > 0.02) fail(`panta celor creați ${customLine.slope.toFixed(3)} ≠ ${line.slope.toFixed(3)}`);
const [lowOvr, highOvr] = [Math.min(...custom.map(([x]) => x)), Math.max(...custom.map(([x]) => x))];
const lineGap = Math.max(Math.abs(customLine.at(lowOvr) - line.at(lowOvr)), Math.abs(customLine.at(highOvr) - line.at(highOvr)));
console.log(`  abaterea dreptei celor creați față de cea a celor reali, pe OVR ${lowOvr}–${highOvr}: ≤ ${lineGap.toFixed(2)}`);
if (lineGap > 0.3) fail(`dreapta celor creați se abate cu ${lineGap.toFixed(2)} > 0,3`);

const recreated = (getBaselinePlayers() as Player[]).slice(0, 200).map((player) => {
  const created = buildCustomPlayer(define(caseIndex++, { role: player.role, masteries: randomMasteries(player.role), target: player.stats }));
  return phasePower(created) - phasePower(player);
});
const recreatedMax = Math.max(...recreated.map(Math.abs));
console.log(`  reali recreați în formular (${recreated.length}, aceleași stats): diferența de putere |max| ${recreatedMax.toFixed(2)}, medie ${(recreated.reduce((s, v) => s + v, 0) / recreated.length).toFixed(3)}`);
if (recreatedMax > 0.3) fail(`un jucător real recreat diferă cu ${recreatedMax.toFixed(2)} > 0,3`);

console.log(failed ? "\nFAIL" : "\nok");
process.exit(failed ? 1 : 0);
