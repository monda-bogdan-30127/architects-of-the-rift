// PLAYTEST_1_FIXES §2.4 — notele jucătorilor în meciuri AI vs AI: media (toți / câștigători / învinși), coada de sus,
// corelația notă ~ log(KDA), inversiunile în aceeași echipă, diferența între roluri, KDA-ul pe rol față de Worlds,
// distribuția etichetelor și percentilele (pentru pragurile de Spirit).
//
//   npx tsx scripts/rating-calibration.ts --games 300 --seed-tag s1 [--json out.json]

import { writeFileSync } from "fs";
import { teams } from "@/app/data/teams";
import type { Role } from "@/app/types/champion";
import { resolveFinishedDraftAssignments, simulateDraftResult } from "@/app/draft-engine/draftEngine";
import { ROLE_ORDER } from "@/app/draft-engine/draftTypes";
import { makeSave, newAiSeries, parseArgs, runTracedDraft } from "./draftHarness";

const { named } = parseArgs(process.argv.slice(2));
const gameCount = Number(named.games ?? 300);
const seedTag = named["seed-tag"] ?? "";

/** Worlds 2026 Main Event (KDA_WORLDS_2026 §1.1). */
const REAL_KDA: Record<Role, number> = { top: 2.63, jungle: 3.57, mid: 3.94, adc: 3.55, support: 3.5 };

type Row = { role: Role; win: boolean; score: number; k: number; d: number; a: number; kp: number; note: string; team: string };
const rows: Row[] = [];
/** MVP-ul jocului (nota cea mai mare din echipa câștigătoare), pe rol. */
const mvpByRole: Record<string, number> = {};

const save = makeSave();
const pairs: [string, string][] = [];
for (let i = 0; i < teams.length; i += 1) for (let j = i + 1; j < teams.length; j += 1) pairs.push([teams[i].slug, teams[j].slug]);
const stride = Math.max(1, Math.floor(pairs.length / gameCount));

for (let index = 0; index < gameCount; index += 1) {
  const [blue, red] = pairs[(index * stride) % pairs.length];
  const series = newAiSeries(`rating${index}${seedTag}`, blue, red);
  const { game } = runTracedDraft(series, save);
  const resolved = resolveFinishedDraftAssignments(game, series, save);
  const result = simulateDraftResult(resolved, series, save);
  const scores = result.playerScores ?? [];
  const mvp = [...scores.filter((score) => score.side === result.winnerSide)].sort((a, b) => b.score - a.score)[0];
  if (mvp) mvpByRole[mvp.role] = (mvpByRole[mvp.role] ?? 0) + 1;
  for (const side of ["blue", "red"] as const) {
    const team = scores.filter((score) => score.side === side);
    const teamKills = team.reduce((sum, score) => sum + score.kills, 0);
    for (const score of team) {
      rows.push({
        role: score.role as Role, win: side === result.winnerSide, score: score.score, k: score.kills, d: score.deaths, a: score.assists,
        kp: teamKills > 0 ? (score.kills + score.assists) / teamKills : 0, note: score.note, team: `${index}:${side}`,
      });
    }
  }
}

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const share = (list: Row[], test: (row: Row) => boolean) => (list.length ? (100 * list.filter(test).length) / list.length : 0);
const kdaOf = (row: Row) => (row.k + row.a) / Math.max(1, row.d);
function correlation(list: Row[]) {
  const x = list.map((row) => Math.log(Math.max(0.1, kdaOf(row))));
  const y = list.map((row) => row.score);
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i += 1) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}
// Inversiuni: în aceeași echipă, A are KDA ≥ 2× și KP mai mare decât B, dar notă mai mică.
let eligible = 0, inverted = 0;
const byTeam = new Map<string, Row[]>();
for (const row of rows) byTeam.set(row.team, [...(byTeam.get(row.team) ?? []), row]);
for (const team of byTeam.values()) {
  for (const a of team) for (const b of team) {
    if (a === b || kdaOf(a) < 2 * kdaOf(b) || a.kp <= b.kp) continue;
    eligible += 1;
    if (a.score < b.score) inverted += 1;
  }
}
const winners = rows.filter((row) => row.win);
const losers = rows.filter((row) => !row.win);
const sorted = rows.map((row) => row.score).sort((a, b) => a - b);
const percentile = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const loserSorted = losers.map((row) => row.score).sort((a, b) => a - b);
/** Procentul notelor de învinși sub o valoare (pentru pragurile de Spirit din serii pierdute). */
const loserRank = (value: number) => (100 * loserSorted.filter((score) => score < value).length) / Math.max(1, loserSorted.length);
const loserPercentile = (p: number) => loserSorted[Math.min(loserSorted.length - 1, Math.floor(loserSorted.length * p))];
const roleMeans = Object.fromEntries(ROLE_ORDER.map((role) => [role, mean(rows.filter((row) => row.role === role).map((row) => row.score))])) as Record<Role, number>;
const roleKda = Object.fromEntries(ROLE_ORDER.map((role) => {
  const list = rows.filter((row) => row.role === role);
  const k = list.reduce((s, r) => s + r.k, 0), d = list.reduce((s, r) => s + r.d, 0), a = list.reduce((s, r) => s + r.a, 0);
  return [role, (k + a) / Math.max(1, d)];
})) as Record<Role, number>;
const notes = new Map<string, number>();
for (const row of rows) notes.set(row.note, (notes.get(row.note) ?? 0) + 1);

const report = {
  games: gameCount,
  scores: rows.length,
  mean: mean(rows.map((row) => row.score)),
  winners: mean(winners.map((row) => row.score)),
  losers: mean(losers.map((row) => row.score)),
  over86All: share(rows, (row) => row.score >= 8.6),
  over86Winners: share(winners, (row) => row.score >= 8.6),
  over90: share(rows, (row) => row.score >= 9.0),
  over95: share(rows, (row) => row.score >= 9.5),
  corrWinners: correlation(winners),
  corrLosers: correlation(losers),
  inversions: eligible ? (100 * inverted) / eligible : 0,
  roleSpread: Math.max(...Object.values(roleMeans)) - Math.min(...Object.values(roleMeans)),
  roleMeans,
  roleKda,
  roleKdaDeviation: Object.fromEntries(ROLE_ORDER.map((role) => [role, (100 * (roleKda[role] - REAL_KDA[role])) / REAL_KDA[role]])),
  percentiles: { p15: percentile(0.15), p50: percentile(0.5), p85: percentile(0.85) },
  loserRanks: { "7.0": loserRank(7.0), "5.5": loserRank(5.5) },
  loserPercentiles: Object.fromEntries([0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7].map((p) => [p, loserPercentile(p)])),
  spiritHigh75: share(rows, (row) => row.score >= 7.5),
  spiritLow45: share(rows, (row) => row.score <= 4.5),
  mvpRoleShare: Object.fromEntries(ROLE_ORDER.map((role) => [role, (100 * (mvpByRole[role] ?? 0)) / gameCount])),
  notes: Object.fromEntries([...notes.entries()].sort((a, b) => b[1] - a[1]).map(([note, count]) => [note, (100 * count) / rows.length])),
};

const f = (value: number, digits = 2) => value.toFixed(digits);
console.log(`Note: ${report.scores} (${gameCount} de jocuri${seedTag ? `, ${seedTag}` : ""})`);
console.log(`media ${f(report.mean)} · câștigători ${f(report.winners)} · învinși ${f(report.losers)}`);
console.log(`≥ 8,6: ${f(report.over86All, 1)}% (câștigători ${f(report.over86Winners, 1)}%) · ≥ 9,0: ${f(report.over90, 1)}% · ≥ 9,5: ${f(report.over95, 1)}%`);
console.log(`corelația notă ~ log(KDA): câștigători ${f(report.corrWinners)} · învinși ${f(report.corrLosers)}`);
console.log(`inversiuni: ${f(report.inversions, 1)}% · diferența între roluri ${f(report.roleSpread)} (${ROLE_ORDER.map((role) => `${role} ${f(roleMeans[role])}`).join(", ")})`);
console.log(`KDA pe rol față de Worlds: ${ROLE_ORDER.map((role) => `${role} ${f(roleKda[role])} (${report.roleKdaDeviation[role] >= 0 ? "+" : ""}${f(report.roleKdaDeviation[role], 1)}%)`).join(", ")}`);
console.log(`percentile: p15 ${f(report.percentiles.p15, 1)} · p50 ${f(report.percentiles.p50, 1)} · p85 ${f(report.percentiles.p85, 1)} · Spirit ≥ 7,5: ${f(report.spiritHigh75, 1)}% · ≤ 4,5: ${f(report.spiritLow45, 1)}%`);
console.log(`învinși: sub 7,0 ${f(report.loserRanks["7.0"], 1)}%, sub 5,5 ${f(report.loserRanks["5.5"], 1)}% · percentile ${Object.entries(report.loserPercentiles).map(([p, v]) => `p${Math.round(Number(p) * 100)} ${f(v, 1)}`).join(", ")}`);
console.log(`MVP de joc pe rol: ${ROLE_ORDER.map((role) => `${role} ${f(report.mvpRoleShare[role], 1)}%`).join(", ")}`);
console.log(`etichete: ${Object.entries(report.notes).map(([note, value]) => `${note} ${f(value, 1)}%`).join(", ")}`);
if (named.json) writeFileSync(named.json, JSON.stringify(report, null, 2));
