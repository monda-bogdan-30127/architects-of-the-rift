// SPIRIT_VOLATILITY §1 — nota așteptată a unui jucător: media notelor jucătorilor cu același OVR pe același rol,
// potrivită pe jocuri simulate (draft AI vs AI, fără echipă controlată) cu o dreaptă pe rol:
//   expected = a_rol + b_rol × (OVR − mediana OVR-ului jucătorilor din echipe)
// Coeficienții rezultați se scriu în DRAFT_THINKING_CONFIG.spirit.expectedScore.
//
//   npx tsx scripts/spirit-expectations.ts --games 800 [--seed-tag e1]

import { teams } from "@/app/data/teams";
import { players } from "@/app/data/players";
import type { Role } from "@/app/types/champion";
import { resolveFinishedDraftAssignments, simulateDraftResult } from "@/app/draft-engine/draftEngine";
import { ROLE_ORDER } from "@/app/draft-engine/draftTypes";
import { calculateOverall } from "@/app/utils/playerUtils";
import { makeSave, newAiSeries, parseArgs, runTracedDraft } from "./draftHarness";

const { named } = parseArgs(process.argv.slice(2));
const gameCount = Number(named.games ?? 800);
const seedTag = named["seed-tag"] ?? "";

const save = makeSave();
const playersById = new Map(players.map((player) => [player.id, player]));
const rostered = Object.values(save.updatedTeamRosters).flatMap((roster) => Object.values(roster)).filter(Boolean);
const ovrs = rostered.map((id) => calculateOverall(playersById.get(id)!.stats)).sort((a, b) => a - b);
const median = ovrs[Math.floor(ovrs.length / 2)];

const pairs: [string, string][] = [];
for (let i = 0; i < teams.length; i += 1) for (let j = i + 1; j < teams.length; j += 1) pairs.push([teams[i].slug, teams[j].slug]);
const stride = Math.max(1, Math.floor(pairs.length / gameCount));

const samples: Record<Role, { x: number; y: number }[]> = { top: [], jungle: [], mid: [], adc: [], support: [] };
for (let index = 0; index < gameCount; index += 1) {
  const [blue, red] = pairs[(index * stride) % pairs.length];
  const series = newAiSeries(`expect${index}${seedTag}`, blue, red);
  const { game } = runTracedDraft(series, save);
  const result = simulateDraftResult(resolveFinishedDraftAssignments(game, series, save), series, save);
  for (const entry of result.playerScores ?? []) {
    const player = entry.playerId ? playersById.get(entry.playerId) : undefined;
    if (!player) continue;
    samples[entry.role].push({ x: calculateOverall(player.stats) - median, y: entry.score });
  }
}

console.log(`# Expected score by role and OVR (${gameCount} games${seedTag ? `, seed ${seedTag}` : ""}; OVR median ${median})\n`);
console.log("| Role | a | b | n | residual SD | expected at 70 / median / 90 |");
console.log("|---|---|---|---|---|---|");
const out: Record<string, { a: number; b: number }> = {};
for (const role of ROLE_ORDER) {
  const rows = samples[role];
  const n = rows.length;
  const mx = rows.reduce((s, r) => s + r.x, 0) / n;
  const my = rows.reduce((s, r) => s + r.y, 0) / n;
  const sxy = rows.reduce((s, r) => s + (r.x - mx) * (r.y - my), 0);
  const sxx = rows.reduce((s, r) => s + (r.x - mx) ** 2, 0);
  const b = sxy / sxx;
  const a = my - b * mx;
  const sd = Math.sqrt(rows.reduce((s, r) => s + (r.y - (a + b * r.x)) ** 2, 0) / n);
  out[role] = { a: Math.round(a * 100) / 100, b: Math.round(b * 1000) / 1000 };
  const at = (ovr: number) => (a + b * (ovr - median)).toFixed(2);
  console.log(`| ${role} | ${a.toFixed(2)} | ${b.toFixed(3)} | ${n} | ${sd.toFixed(2)} | ${at(70)} / ${at(median)} / ${at(90)} |`);
}
console.log(`\nCONFIG ${JSON.stringify({ median, byRole: out })}`);
