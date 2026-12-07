// PLAYTEST_1_FIXES §6 pas 1 — raportul damage-ului pe faze (teamDamage.ts). Doar citește.
//
//   npx tsx scripts/team-damage-report.ts [--games 300] [--seed-tag s1]
//
// 1. Acoperirea datelor: pe rol, câți campioni au măcar un offer de damage (burstDamage / sustainedDamage / poke).
// 2. Compozițiile AI-ului (AI vs AI, fără istoric): distribuția damage-ului echipei pe fiecare fază (percentile) și
//    câte compoziții ar fi sub pragurile candidate.
// 3. Compoziții de test (3 tancuri + Galio + hyper carry, dive, poke, protect-the-ADC…): damage-ul pe faze.

import { teams } from "@/app/data/teams";
import { champions } from "@/app/data/champions";
import type { Role } from "@/app/types/champion";
import { ROLE_ORDER, type DraftGameState } from "@/app/draft-engine/draftTypes";
import { commitActionToGame, getAiChoice, getCurrentStep, resolveFinishedDraftAssignments } from "@/app/draft-engine/draftEngine";
import { DAMAGE_PHASES, getChampionBaseDamage, getChampionDamage, getTeamDamage, type DamagePhase } from "@/app/draft-engine/teamDamage";
import { DRAFT_THINKING_CONFIG } from "@/app/draft-engine/draftThinkingConfig";
import { makeSave, newAiSeries, parseArgs } from "./draftHarness";

const { named } = parseArgs(process.argv.slice(2));
const games = Number(named.games ?? 300);
const seedTag = named["seed-tag"] ?? "";
const byId = new Map(champions.map((champion) => [champion.id, champion]));
const getChampion = (id: string) => byId.get(id);
const fmt = (value: number) => value.toFixed(1);
const pct = (value: number) => `${(100 * value).toFixed(1)}%`;

// ─── 1. Acoperirea datelor ───────────────────────────────────────────────────
console.log("## 1. Acoperirea datelor (offers de damage pe rol)\n");
console.log("| Rol | Campioni | Cu offer de damage | Fără (fallback) | Damage de bază mediu | Exemple fără |");
console.log("|---|---|---|---|---|---|");
for (const role of ROLE_ORDER) {
  const list = champions.filter((champion) => champion.roles.includes(role));
  const bases = list.map((champion) => ({ id: champion.id, ...getChampionBaseDamage(champion, role) }));
  const without = bases.filter((entry) => !entry.fromOffers);
  const mean = bases.reduce((sum, entry) => sum + entry.value, 0) / Math.max(1, bases.length);
  console.log(`| ${role} | ${list.length} | ${list.length - without.length} | ${without.length} | ${fmt(mean)} | ${without.slice(0, 8).map((entry) => entry.id).join(", ")} |`);
}

// ─── 2. Compozițiile AI-ului ─────────────────────────────────────────────────
const save = makeSave();
const pairs: [string, string][] = [];
for (let i = 0; i < teams.length; i += 1) for (let j = i + 1; j < teams.length; j += 1) pairs.push([teams[i].slug, teams[j].slug]);
const stride = Math.max(1, Math.floor(pairs.length / games));
const comps: { assignments: Partial<Record<Role, string>>; damage: Record<DamagePhase, number> }[] = [];
for (let index = 0; index < games; index += 1) {
  const [blue, red] = pairs[(index * stride) % pairs.length];
  const series = newAiSeries(`td${index}${seedTag}`, blue, red);
  let game: DraftGameState = series.games[0];
  for (let step = getCurrentStep(game); step; step = getCurrentStep(game)) {
    const choice = getAiChoice(series, game, step, save);
    if (!choice) break;
    game = commitActionToGame(game, choice.championId, step.side, step.action, choice.projectedRole ?? null);
  }
  const resolved = resolveFinishedDraftAssignments(game, series, save);
  for (const assignments of [resolved.assignmentsBlue, resolved.assignmentsRed]) {
    comps.push({ assignments, damage: getTeamDamage(assignments, getChampion) });
  }
}
const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];
};
console.log(`\n## 2. Compozițiile AI-ului (${comps.length} de echipe, ${games} de drafturi${seedTag ? `, seed ${seedTag}` : ""})\n`);
console.log("| Fază | p5 | p10 | p25 | p50 | p75 | p90 | min |");
console.log("|---|---|---|---|---|---|---|---|");
const thresholds: Record<DamagePhase, { p5: number; p10: number }> = { early: { p5: 0, p10: 0 }, mid: { p5: 0, p10: 0 }, late: { p5: 0, p10: 0 } };
for (const phase of DAMAGE_PHASES) {
  const values = comps.map((comp) => comp.damage[phase]);
  thresholds[phase] = { p5: quantile(values, 0.05), p10: quantile(values, 0.1) };
  console.log(`| ${phase} | ${[0.05, 0.1, 0.25, 0.5, 0.75, 0.9].map((q) => fmt(quantile(values, q))).join(" | ")} | ${fmt(Math.min(...values))} |`);
}
// Pragurile candidate: rotunjite la 0,5 sub p10 / p5; cât de des ar ieși „Low damage” pe fază și pe oricare fază.
const roundDown = (value: number) => Math.floor(value * 2) / 2;
for (const [label, pick] of [["~p10", (t: { p5: number; p10: number }) => roundDown(t.p10)], ["~p5", (t: { p5: number; p10: number }) => roundDown(t.p5)]] as const) {
  const cut = Object.fromEntries(DAMAGE_PHASES.map((phase) => [phase, pick(thresholds[phase])])) as Record<DamagePhase, number>;
  const perPhase = DAMAGE_PHASES.map((phase) => `${phase} < ${fmt(cut[phase])}: ${pct(comps.filter((comp) => comp.damage[phase] < cut[phase]).length / comps.length)}`);
  const any = comps.filter((comp) => DAMAGE_PHASES.some((phase) => comp.damage[phase] < cut[phase])).length / comps.length;
  console.log(`\nPrag ${label}: ${perPhase.join(" · ")} · pe oricare fază: ${pct(any)}`);
}
{
  const cut = DRAFT_THINKING_CONFIG.teamDamage.lowDamageThreshold;
  const perPhase = DAMAGE_PHASES.map((phase) => `${phase} < ${fmt(cut[phase])}: ${pct(comps.filter((comp) => comp.damage[phase] < cut[phase]).length / comps.length)}`);
  const any = comps.filter((comp) => DAMAGE_PHASES.some((phase) => comp.damage[phase] < cut[phase])).length / comps.length;
  console.log(`
Pragul din config (lowDamageThreshold): ${perPhase.join(" · ")} · pe oricare fază: ${pct(any)}`);
}
const lowest = [...comps].sort((a, b) => a.damage.mid - b.damage.mid).slice(0, 5);
console.log("\nCele mai slabe 5 compoziții AI (după mid):");
for (const comp of lowest) {
  console.log(`- ${ROLE_ORDER.map((role) => comp.assignments[role] ?? "?").join(" / ")}: ${DAMAGE_PHASES.map((phase) => `${phase} ${fmt(comp.damage[phase])}`).join(", ")}`);
}

// ─── 3. Compoziții de test ───────────────────────────────────────────────────
const TEST_COMPS: { name: string; comp: Record<Role, string> }[] = [
  { name: "3 tancuri + Galio + hyper carry (playtest)", comp: { top: "ornn", jungle: "sejuani", mid: "galio", adc: "kogmaw", support: "nautilus" } },
  { name: "3 tancuri + Galio + Jinx", comp: { top: "ksante", jungle: "maokai", mid: "galio", adc: "jinx", support: "alistar" } },
  { name: "Dive cu 2 asasini", comp: { top: "camille", jungle: "lee-sin", mid: "akali", adc: "kalista", support: "rell" } },
  { name: "Dive: Diana + Zed", comp: { top: "rumble", jungle: "diana", mid: "zed", adc: "kalista", support: "leona" } },
  { name: "Poke", comp: { top: "jayce", jungle: "nidalee", mid: "xerath", adc: "varus", support: "karma" } },
  { name: "Protect-the-ADC", comp: { top: "ornn", jungle: "sejuani", mid: "orianna", adc: "kogmaw", support: "lulu" } },
  { name: "Meta standard", comp: { top: "rumble", jungle: "vi", mid: "syndra", adc: "ezreal", support: "renata-glasc" } },
  { name: "Lane bully early", comp: { top: "camille", jungle: "lee-sin", mid: "syndra", adc: "kalista", support: "nautilus" } },
];
console.log("\n## 3. Compoziții de test\n");
console.log(`| Compoziție | early | mid | late | Low damage (prag din config) | pe campion (early / mid / late) |`);
console.log("|---|---|---|---|---|---|");
for (const { name, comp } of TEST_COMPS) {
  const damage = getTeamDamage(comp, getChampion);
  const low = DAMAGE_PHASES.filter((phase) => damage[phase] < DRAFT_THINKING_CONFIG.teamDamage.lowDamageThreshold[phase]);
  const detail = ROLE_ORDER.map((role) => {
    const champion = byId.get(comp[role])!;
    return `${champion.id} ${DAMAGE_PHASES.map((phase) => fmt(getChampionDamage(champion, role, phase))).join("/")}`;
  }).join("; ");
  console.log(`| ${name} | ${fmt(damage.early)} | ${fmt(damage.mid)} | ${fmt(damage.late)} | ${low.join(", ") || "—"} | ${detail} |`);
}
