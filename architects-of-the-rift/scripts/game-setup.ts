// GAME_SETUP §9.2 — verificările variantelor de start, pe salvarea construită de `buildDraftSave` (fără UI):
//   1. Current roster pe toate cele 42 de echipe: rosterul real, fără niciun transfer, peste buget permis;
//   2. echipă existentă + Draft new: schimbul direct păstrează toate rosterele întregi (rostere aleatoare).
//
//   npx tsx scripts/game-setup.ts
//
// Iese cu cod 1 la prima regulă încălcată.

import { players } from "@/app/data/players";
import { teams } from "@/app/data/teams";
import { MAX_IMPORTS, countImports, isLeagueRegion } from "@/app/data/regions";
import { buildDraftSave, getRegionBudget, rosterPointsOf } from "@/app/draft-engine/buildDraftSave";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import type { Role } from "@/app/types/champion";
import { DEFAULT_GAME_SETTINGS, type GameSettings } from "@/app/utils/gameSettings";

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const playersById = new Map(players.map((player) => [player.id, player]));
const failures: string[] = [];
const fail = (message: string) => failures.push(message);

const currentRosterOf = (teamId: string) =>
  Object.fromEntries(ROLES.map((role) => [role, players.find((player) => player.teamId === teamId && player.role === role)?.id ?? ""])) as Record<Role, string>;

/** Toate echipele: 5 titulari unici, pe rolul lor, fiecare jucător într-un singur loc (echipă sau agent liber). */
function checkSaveIntegrity(save: DraftSave, label: string) {
  const seen = new Map<string, string>();
  for (const team of teams) {
    const roster = save.updatedTeamRosters[team.id];
    if (!roster) {
      fail(`${label}: ${team.id} fără roster`);
      continue;
    }
    for (const role of ROLES) {
      const player = playersById.get(roster[role]);
      if (!player) fail(`${label}: ${team.id} ${role} gol (${roster[role] || "—"})`);
      else if (player.role !== role) fail(`${label}: ${team.id} ${role} = ${player.id} (${player.role})`);
      else if (seen.has(player.id)) fail(`${label}: ${player.id} și la ${seen.get(player.id)} și la ${team.id}`);
      else seen.set(player.id, team.id);
      if (player && save.playerTeamAssignments[player.id] !== team.id) fail(`${label}: assignment ${player.id} = ${save.playerTeamAssignments[player.id]}, nu ${team.id}`);
    }
  }
  for (const freeAgentId of save.freeAgentPlayerIds) {
    if (seen.has(freeAgentId)) fail(`${label}: agentul liber ${freeAgentId} e și la ${seen.get(freeAgentId)}`);
    else seen.set(freeAgentId, "free-agent");
  }
  if (seen.size !== players.length) fail(`${label}: ${seen.size} jucători plasați din ${players.length}`);
}

// ─── 1. Current roster ───────────────────────────────────────────────────────

const currentLines: string[] = [];
let overBudget = 0;
const settingsVariants: GameSettings[] = [
  { ...DEFAULT_GAME_SETTINGS, rosterMode: "current" },
  { ...DEFAULT_GAME_SETTINGS, rosterMode: "current", budget: false },
];
for (const team of teams) {
  const selection = currentRosterOf(team.id);
  for (const settings of settingsVariants) {
    const save = buildDraftSave({ region: team.region, teamSlug: team.slug, selection, settings });
    const label = `current ${team.slug}${settings.budget ? "" : " (budget off)"}`;
    checkSaveIntegrity(save, label);
    // Fără niciun transfer: toate rosterele și agenții liberi rămân ca în date.
    for (const other of teams) {
      const original = currentRosterOf(other.id);
      if (ROLES.some((role) => save.updatedTeamRosters[other.id][role] !== original[role])) fail(`${label}: rosterul ${other.id} s-a schimbat`);
    }
    if (save.freeAgentPlayerIds.length !== players.filter((player) => player.teamId === "free-agent").length) fail(`${label}: agenții liberi s-au schimbat`);
    if (JSON.stringify(save.settings) !== JSON.stringify(settings)) fail(`${label}: settings ${JSON.stringify(save.settings)}`);
  }
  const imports = isLeagueRegion(team.region) ? countImports(ROLES.map((role) => playersById.get(selection[role])!), team.region) : 0;
  if (imports > MAX_IMPORTS) fail(`current ${team.slug}: ${imports} importuri`);
  const used = rosterPointsOf(selection);
  const budget = getRegionBudget(team.region);
  if (used > budget) {
    overBudget += 1;
    currentLines.push(`  ${team.region.toUpperCase()} ${team.abbreviation.padEnd(5)} ${used} RP / ${budget} (leftRp ${budget - used}), ${imports} imports`);
  }
}
console.log(`1. Current roster: ${teams.length} echipe; peste buget (permis): ${overBudget}`);
currentLines.forEach((line) => console.log(line));

// ─── 2. Echipă existentă, Draft new: schimbul direct ────────────────────────

let seed = 20261222;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const SWAP_RUNS = 500;
for (let run = 0; run < SWAP_RUNS; run += 1) {
  const team = teams[Math.floor(random() * teams.length)];
  const selection = Object.fromEntries(
    ROLES.map((role) => {
      const pool = players.filter((player) => player.role === role);
      return [role, pool[Math.floor(random() * pool.length)].id];
    }),
  ) as Record<Role, string>;
  const save = buildDraftSave({ region: team.region, teamSlug: team.slug, selection, settings: DEFAULT_GAME_SETTINGS });
  checkSaveIntegrity(save, `swap #${run} ${team.slug}`);
  if (ROLES.some((role) => save.updatedTeamRosters[team.id][role] !== selection[role])) fail(`swap #${run} ${team.slug}: rosterul userului diferă de selecție`);
}
console.log(`2. Echipă existentă, Draft new: ${SWAP_RUNS} rostere aleatoare`);

if (failures.length) {
  console.error(`\ngame-setup: ${failures.length} probleme`);
  failures.slice(0, 40).forEach((message) => console.error(`  ${message}`));
  process.exit(1);
}
console.log("\ngame-setup: ok");
