// GAME_SETUP §9.2 — verificările variantelor de start, pe salvarea construită de `buildDraftSave` (fără UI):
//   1. Current roster pe toate cele 42 de echipe: rosterul real, fără niciun transfer, peste buget permis;
//   2. echipă existentă + Draft new: schimbul direct păstrează toate rosterele întregi (rostere aleatoare);
//   3. echipa creată în fiecare ligă: fiecare titular al unei echipe e luat o dată (§6.4: înlocuitorii pe
//      naționalitate / local / limita de nivel, cu lista cazurilor); toate echipele rămân cu 5 titulari unici, pe
//      rolul lor, cu cel mult 2 importuri;
//   4. liga impară (§6.3), cu echipa creată înregistrată: runde, serii, fiecare pereche o dată, o singură rundă liberă
//      pe echipă, id-urile cu `custom-team` citite corect. Split-ul simulat: scripts/custom-team-split.ts.
//   5. LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §F: cu 24 de jucători creați în registru, niciun înlocuitor ales de o echipă AI
//      (și niciun candidat respins de limita de nivel) nu e jucător creat; în salvare rămân toți agenți liberi.
//
//   npx tsx scripts/game-setup.ts
//
// Iese cu cod 1 la prima regulă încălcată.

import { players } from "@/app/data/players";
import { teams } from "@/app/data/teams";
import { MAX_IMPORTS, countImports, isImportForRegion, isLeagueRegion } from "@/app/data/regions";
import { buildDraftSave, getRegionBudget, planReplacementsForSelection, rosterPointsOf } from "@/app/draft-engine/buildDraftSave";
import { CUSTOM_TEAM_ID, getRegionTeams, registerCustomTeam, splitSeriesTeamSlugs } from "@/app/data/teamRegistry";
import { buildRoundRobinSchedule } from "@/app/utils/leagueBracket";
import { LEAGUE_REGIONS, type LeagueRegion } from "@/app/data/regions";
import { calculateOverall } from "@/app/utils/playerUtils";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import type { Role } from "@/app/types/champion";
import { DEFAULT_GAME_SETTINGS, type GameSettings } from "@/app/utils/gameSettings";
import { registerCustomPlayers } from "@/app/data/playerRegistry";
import { buildCustomPlayer, isCustomPlayerId, type CustomPlayerDefinition } from "@/app/utils/customPlayers";

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const playersById = new Map(players.map((player) => [player.id, player]));
const failures: string[] = [];
const fail = (message: string) => failures.push(message);

const currentRosterOf = (teamId: string) =>
  Object.fromEntries(ROLES.map((role) => [role, players.find((player) => player.teamId === teamId && player.role === role)?.id ?? ""])) as Record<Role, string>;

/**
 * Toate echipele: 5 titulari unici, pe rolul lor, fiecare jucător într-un singur loc (echipă sau agent liber);
 * `importLimit` = și cel mult MAX_IMPORTS importuri la fiecare echipă.
 */
function checkSaveIntegrity(save: DraftSave, label: string, importLimit = false) {
  const seen = new Map<string, string>();
  const teamIds = [...teams.map((team) => team.id), ...(save.customTeam ? [CUSTOM_TEAM_ID] : [])];
  for (const teamId of teamIds) {
    const team = { id: teamId, region: teamId === CUSTOM_TEAM_ID ? save.customTeam!.region : teams.find((entry) => entry.id === teamId)!.region };
    const roster = save.updatedTeamRosters[team.id];
    if (!roster) {
      fail(`${label}: ${team.id} fără roster`);
      continue;
    }
    if (importLimit && isLeagueRegion(team.region)) {
      const imports = countImports(ROLES.flatMap((role) => (playersById.get(roster[role]) ? [playersById.get(roster[role])!] : [])), team.region);
      if (imports > MAX_IMPORTS) fail(`${label}: ${team.id} are ${imports} importuri`);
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

// ─── 3. Echipa creată: fiecare titular luat o dată ─────────────────────────

const ovr = (id: string) => calculateOverall(playersById.get(id)!.stats);
const freeAgents = players.filter((player) => player.teamId === "free-agent");
/** Rosterul de umplutură al echipei create: agenți liberi locali (cel mai mic id), ca rosterul ei să fie valid. */
const fillerFor = (region: LeagueRegion, role: Role) =>
  (freeAgents.filter((player) => player.role === role && !isImportForRegion(player, region)).sort((a, b) => a.id.localeCompare(b.id))[0] ?? freeAgents.find((player) => player.role === role))!.id;
const starters = players.filter((player) => player.teamId !== "free-agent");
const ruleCounts: Record<string, Record<string, number>> = {};
const gapCases: string[] = [];
for (const region of LEAGUE_REGIONS) {
  for (const starter of starters) {
    const selection = Object.fromEntries(ROLES.map((role) => [role, role === starter.role ? starter.id : fillerFor(region, role)])) as Record<Role, string>;
    const customTeam = { name: "Test Team", abbreviation: "TST", region, color: "#10E4F9" };
    const save = buildDraftSave({ region, teamSlug: CUSTOM_TEAM_ID, selection, settings: DEFAULT_GAME_SETTINGS, customTeam });
    const label = `custom ${region} ← ${starter.id}`;
    checkSaveIntegrity(save, label, true);
    if (ROLES.some((role) => save.updatedTeamRosters[CUSTOM_TEAM_ID][role] !== selection[role])) fail(`${label}: rosterul echipei create diferă`);
    if (save.controlledTeamSlug !== CUSTOM_TEAM_ID || save.customTeam?.region !== region) fail(`${label}: controlledTeamSlug / customTeam greșite`);
    // Statistica pe regulă, pe liga echipei care pierde jucătorul (aceeași în toate cele 4 rulări: o numărăm o dată).
    if (region !== "lck") continue;
    const moves = planReplacementsForSelection(selection);
    const move = moves.find((entry) => entry.departedId === starter.id);
    if (!move) {
      fail(`${label}: fără înlocuitor`);
      continue;
    }
    const league = teams.find((team) => team.id === move.teamId)!.region.toUpperCase();
    ruleCounts[league] ??= { nationality: 0, local: 0, "level-gap": 0 };
    ruleCounts[league][move.rule] += 1;
    if (move.rule === "level-gap") {
      gapCases.push(
        `  ${league} ${move.teamId.padEnd(8)} ${playersById.get(starter.id)!.name} (${ovr(starter.id)}) → ${playersById.get(move.replacementId)!.name} (${ovr(move.replacementId)}), ` +
          `nu ${playersById.get(move.rejectedId!)!.name} (${ovr(move.rejectedId!)})`,
      );
    }
  }
}
console.log(`3. Echipa creată în fiecare ligă: ${starters.length} titulari × ${LEAGUE_REGIONS.length} ligi`);
console.log("   Înlocuitori, pe liga echipei care pierde jucătorul (aceeași naționalitate / local / limita de nivel):");
for (const [league, counts] of Object.entries(ruleCounts)) console.log(`   ${league}: ${counts.nationality} / ${counts.local} / ${counts["level-gap"]}`);
console.log(`   Limita de nivel aplicată: ${gapCases.length}`);
gapCases.forEach((line) => console.log(line));

// ─── 4. Liga impară ─────────────────────────────────────────────────────────

const ODD: Record<LeagueRegion, [teams: number, series: number]> = { lck: [11, 55], lec: [11, 55], lpl: [15, 105], lcs: [9, 36] };
for (const region of LEAGUE_REGIONS) {
  registerCustomTeam({ name: "Test Team", abbreviation: "TST", region, color: "#10E4F9" });
  const [teamCount, seriesCount] = ODD[region];
  const leagueTeams = getRegionTeams(region);
  if (leagueTeams.length !== teamCount || leagueTeams.at(-1)?.slug !== CUSTOM_TEAM_ID) fail(`odd ${region}: ${leagueTeams.length} echipe, ultima ${leagueTeams.at(-1)?.slug}`);
  for (const [legs, shuffle] of [[1, null], [1, { splitIndex: 0 }], [1, { splitIndex: 5 }], [2, null]] as const) {
    const schedule = buildRoundRobinSchedule(region, legs, shuffle);
    const label = `odd ${region} legs ${legs} ${JSON.stringify(shuffle)}`;
    if (schedule.length !== seriesCount * legs || new Set(schedule.map((series) => series.id)).size !== schedule.length) fail(`${label}: ${schedule.length} serii`);
    const rounds = new Set(schedule.map((series) => series.round)).size;
    if (rounds !== teamCount * legs) fail(`${label}: ${rounds} runde`);
    for (const series of schedule) {
      const slugs = splitSeriesTeamSlugs(series.id);
      if (slugs?.left !== series.leftTeamSlug || slugs?.right !== series.rightTeamSlug) fail(`${label}: ${series.id} citit ${JSON.stringify(slugs)}`);
    }
    for (const team of leagueTeams) {
      const played = schedule.filter((series) => series.leftTeamSlug === team.slug || series.rightTeamSlug === team.slug);
      const opponents = new Set(played.map((series) => (series.leftTeamSlug === team.slug ? series.rightTeamSlug : series.leftTeamSlug)));
      if (new Set(played.map((series) => series.round)).size !== played.length) fail(`${label}: ${team.slug} de două ori într-o rundă`);
      if (rounds - played.length !== legs || opponents.size !== teamCount - 1) fail(`${label}: ${team.slug} ${played.length} serii, ${opponents.size} adversari`);
    }
  }
}
registerCustomTeam(null);
console.log(`4. Liga impară: ${LEAGUE_REGIONS.map((region) => `${region.toUpperCase()} ${ODD[region][0]} echipe / ${ODD[region][1]} serii`).join(", ")}`);

// ─── 5. Jucătorii creați nu sunt înlocuitori (LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §F) ──────────────

// 24 de jucători creați, copii ale unor titulari răspândiți pe tot intervalul de OVR al rolului (seed, naționalitate,
// campioni): ca OVR și naționalitate ar fi deseori cel mai apropiat înlocuitor, deci regula chiar e pusă la încercare.
const strongest = [...starters].sort((a, b) => ovr(b.id) - ovr(a.id) || a.id.localeCompare(b.id));
const customLibrary: CustomPlayerDefinition[] = Array.from({ length: 24 }, (_, index) => {
  const role = ROLES[index % ROLES.length];
  const ofRole = strongest.filter((player) => player.role === role);
  const model = ofRole[Math.floor((Math.floor(index / ROLES.length) * ofRole.length) / 5)];
  return {
    id: `custom-setup${index}`,
    name: `Setup ${index}`,
    role,
    nationalities: [...model.nationalities],
    targetStats: { ...model.stats },
    seed: { ...model.advancedProfile.seed },
    primaryAdjustments: {},
    masteries: Object.fromEntries(model.bestChampions.map((championId) => [championId, "S" as const])),
    createdAt: index,
  };
});
registerCustomPlayers(customLibrary.map(buildCustomPlayer));
let customChecked = 0;
let customOffered = 0;
for (const region of LEAGUE_REGIONS) {
  for (const starter of starters) {
    const selection = Object.fromEntries(ROLES.map((role) => [role, role === starter.role ? starter.id : fillerFor(region, role)])) as Record<Role, string>;
    for (const move of planReplacementsForSelection(selection)) {
      customChecked += 1;
      if (isCustomPlayerId(move.replacementId) || (move.rejectedId && isCustomPlayerId(move.rejectedId))) {
        customOffered += 1;
        fail(`custom ${region} ← ${starter.id}: ${move.teamId} ia jucătorul creat ${move.rejectedId && isCustomPlayerId(move.rejectedId) ? move.rejectedId : move.replacementId}`);
      }
    }
  }
}
// Salvarea întreagă, o dată pe ligă: agenții liberi includ jucătorii creați, dar niciunul nu ajunge la o echipă AI.
for (const region of LEAGUE_REGIONS) {
  const leagueStars = strongest.filter((player) => teams.find((team) => team.id === player.teamId)?.region === region);
  const selection = Object.fromEntries(ROLES.map((role) => [role, leagueStars.find((player) => player.role === role)!.id])) as Record<Role, string>;
  const save = buildDraftSave({ region, teamSlug: CUSTOM_TEAM_ID, selection, settings: DEFAULT_GAME_SETTINGS, customTeam: { name: "Test Team", abbreviation: "TST", region, color: "#10E4F9" } });
  const placed = Object.entries(save.updatedTeamRosters).flatMap(([teamId, roster]) => Object.values(roster).filter((id) => isCustomPlayerId(id)).map((id) => `${teamId}:${id}`));
  if (placed.length) fail(`custom ${region}, salvarea: jucători creați în echipe AI: ${placed.join(", ")}`);
  if (customLibrary.some((definition) => !save.freeAgentPlayerIds.includes(definition.id))) fail(`custom ${region}, salvarea: un jucător creat nu mai e agent liber`);
}
registerCustomPlayers(undefined);
console.log(`5. Jucătorii creați (${customLibrary.length} în bibliotecă): ${customChecked} înlocuitori verificați, ${customOffered} jucători creați aleși`);

if (failures.length) {
  console.error(`\ngame-setup: ${failures.length} probleme`);
  failures.slice(0, 40).forEach((message) => console.error(`  ${message}`));
  process.exit(1);
}
console.log("\ngame-setup: ok");
