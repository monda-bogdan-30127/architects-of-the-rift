// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §D.2 — editorul de ligă, fără UI. Nu intră în `npm run check` (split-ul durează).
//
//   1. 200 de mutări aleatoare valide pe toate ligile (funcțiile editorului): după fiecare, toate echipele au 5 titulari
//      unici, pe rolul lor, cu cel mult 2 importuri; niciun jucător în două echipe; agenții liberi = exact cei din afară.
//      Plus RESET TEAM, RESET ALL și o mutare care face 3 importuri (trebuie să blocheze).
//   2. Salvarea din lumea editată (`buildDraftSave`): Current roster și Draft new (schimb direct, agent liber), cu
//      aceleași invariante; lumea reală dată explicit produce exact salvarea de acum.
//   3. Un split simulat: liga userului serie cu serie (cu playoff-ul), celelalte trei prin calea worker-ului
//      (`simulateNextOtherLeagueSeries`). Fiecare rând din jurnalul de joc are jucătorul în echipa din lumea editată.
//
//   npx tsx scripts/league-editor.ts [--moves 200] [--no-split]
const store = new Map<string, string>();
const ls = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
  clear: () => store.clear(),
};
const scope = globalThis as unknown as Record<string, unknown>;
scope.window = { localStorage: ls, dispatchEvent: () => true, addEventListener: () => {}, removeEventListener: () => {} };
scope.localStorage = ls;
scope.CustomEvent = class {
  constructor(public type: string) {}
};

import { teams } from "@/app/data/teams";
import { getPlayerById, getPlayers } from "@/app/data/playerRegistry";
import { MAX_IMPORTS } from "@/app/data/regions";
import { getLeagueFormat } from "@/app/data/leagueFormats";
import { registerCustomTeam, splitSeriesTeamSlugs } from "@/app/data/teamRegistry";
import { buildDraftSave, getBaseRosters } from "@/app/draft-engine/buildDraftSave";
import { createInitialSeries } from "@/app/draft-engine/draftEngine";
import { simulateAiVsAiSeries } from "@/app/draft-engine/aiSeriesSimulator";
import { simulateNextOtherLeagueSeries } from "@/app/draft-engine/otherLeaguesSim";
import { readGameLog } from "@/app/draft-engine/gameLogStorage";
import { invalidateStorageCache } from "@/app/utils/storageCache";
import { DEFAULT_GAME_SETTINGS } from "@/app/utils/gameSettings";
import { buildRoundRobinSchedule, buildStandings, getCurrentPlayoffRound, getPlayoffChampionSlug, getSeriesMeta, resolveBracket, type SeriesState } from "@/app/utils/leagueBracket";
import {
  ROLE_ORDER,
  getBaseWorld,
  movePlayer,
  resetAll,
  resetTeam,
  teamOfPlayer,
  teamsOverImportLimit,
  validateWorld,
  type LeagueWorld,
} from "@/app/utils/leagueEditor";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import type { Role } from "@/app/types/champion";

const args = process.argv.slice(2);
const MOVES = Number(args[args.indexOf("--moves") + 1]) || 200;
const SPLIT = !args.includes("--no-split");
const started = Date.now();

const failures: string[] = [];
const check = (ok: boolean, message: string) => {
  if (!ok) failures.push(message);
};

let seed = 20261224;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)];

/** Invariantele unei salvări: fiecare echipă 5 titulari unici pe rolul lor, agenții liberi = restul, asignările la fel. */
function checkSave(save: DraftSave, label: string) {
  const seen = new Set<string>();
  for (const team of teams) {
    const roster = save.updatedTeamRosters[team.id];
    for (const role of ROLE_ORDER) {
      const player = getPlayerById(roster?.[role]);
      check(Boolean(player) && player!.role === role, `${label}: ${team.id}/${role} = ${roster?.[role]}`);
      check(!seen.has(roster?.[role] ?? ""), `${label}: ${roster?.[role]} în două echipe`);
      seen.add(roster?.[role] ?? "");
      check(save.playerTeamAssignments[roster?.[role] ?? ""] === team.id, `${label}: asignarea lui ${roster?.[role]}`);
    }
  }
  const free = getPlayers().filter((player) => !seen.has(player.id)).map((player) => player.id).sort();
  check([...save.freeAgentPlayerIds].sort().join(",") === free.join(","), `${label}: agenții liberi nu sunt complementul`);
  for (const id of save.freeAgentPlayerIds) check(save.playerTeamAssignments[id] === "free-agent", `${label}: ${id} nu e agent liber`);
}

// ─── 1. Mutările ─────────────────────────────────────────────────────────────

let world: LeagueWorld = getBaseWorld();
check(validateWorld(world).length === 0, `lumea reală: ${validateWorld(world).join("; ")}`);
let valid = 0;
let rejected = 0;
let swaps = 0;
let signings = 0;
for (let attempt = 0; valid < MOVES && attempt < MOVES * 50; attempt += 1) {
  const fromFreeAgents = random() < 0.35;
  const owner = teamOfPlayer(world.rosters);
  const playerId = fromFreeAgents ? pick(world.freeAgentIds) : pick([...owner.keys()]);
  const player = getPlayerById(playerId)!;
  const target = pick(teams.filter((team) => team.id !== owner.get(playerId)));
  const next = movePlayer(world, playerId, { teamId: target.id, role: player.role });
  if (next === world) {
    check(false, `mutarea ${playerId} → ${target.id} n-a avut efect`);
    continue;
  }
  if (teamsOverImportLimit(next).length) {
    rejected += 1; // mutare invalidă (al treilea import): editorul ar bloca CONTINUE, deci n-o păstrăm
    continue;
  }
  world = next;
  valid += 1;
  if (fromFreeAgents) signings += 1;
  else swaps += 1;
  const problems = validateWorld(world);
  check(problems.length === 0, `după mutarea ${valid}: ${problems.slice(0, 3).join("; ")}`);
}
check(valid === MOVES && world.moves === MOVES, `${valid} mutări valide, contorul ${world.moves}`);
const changedTeams = teams.filter((team) => ROLE_ORDER.some((role) => world.rosters[team.id][role] !== getBaseRosters()[team.id][role])).length;

// Al treilea import: o mutare care îl face trebuie să fie văzută (echipa marcată, CONTINUE blocat).
let blockedFound = "";
for (const team of teams) {
  if (blockedFound) break;
  for (const role of ROLE_ORDER) {
    const candidate = world.freeAgentIds.map((id) => getPlayerById(id)!).find((p) => p.role === role && teamsOverImportLimit(movePlayer(world, p.id, { teamId: team.id, role })).includes(team.id));
    if (candidate) {
      const over = movePlayer(world, candidate.id, { teamId: team.id, role });
      check(validateWorld(over).some((problem) => problem.includes("importuri")), `${team.id}: al treilea import nu apare în validare`);
      blockedFound = `${team.id} (${candidate.name} pe ${role}, > ${MAX_IMPORTS} importuri)`;
      break;
    }
  }
}
check(Boolean(blockedFound), "nicio mutare nu face al treilea import");

// RESET TEAM și RESET ALL.
const resetTarget = teams.find((team) => ROLE_ORDER.some((role) => world.rosters[team.id][role] !== getBaseRosters()[team.id][role]))!;
const afterReset = resetTeam(world, resetTarget.id);
check(ROLE_ORDER.every((role) => afterReset.rosters[resetTarget.id][role] === getBaseRosters()[resetTarget.id][role]), `RESET TEAM ${resetTarget.id}`);
check(validateWorld(afterReset).filter((p) => !p.includes("importuri")).length === 0, `RESET TEAM: ${validateWorld(afterReset).join("; ")}`);
check(JSON.stringify(resetAll()) === JSON.stringify(getBaseWorld()), "RESET ALL ≠ lumea reală");

// ─── 2. Salvarea ─────────────────────────────────────────────────────────────

// Lumea reală dată explicit = salvarea de acum, octet cu octet.
let identical = 0;
for (const team of teams.slice(0, 12)) {
  const base = getBaseRosters()[team.id];
  const fa = getBaseWorld().freeAgentIds.map((id) => getPlayerById(id)!).find((p) => p.role === "mid")!;
  const other = teams.find((entry) => entry.id !== team.id)!;
  for (const selection of [base, { ...base, mid: fa.id }, { ...base, adc: getBaseRosters()[other.id].adc }]) {
    const input = { region: team.region, teamSlug: team.slug, selection, settings: DEFAULT_GAME_SETTINGS };
    const a = JSON.stringify(buildDraftSave(input));
    const b = JSON.stringify(buildDraftSave({ ...input, world: getBaseWorld() }));
    check(a === b, `${team.id}: lumea reală explicită schimbă salvarea`);
    if (a === b) identical += 1;
  }
}

const userTeam = teams.find((team) => team.region === "lck")!;
const currentSave = buildDraftSave({ region: "lck", teamSlug: userTeam.slug, selection: { ...world.rosters[userTeam.id] }, settings: { ...DEFAULT_GAME_SETTINGS, rosterMode: "current", leagueRosters: "custom" }, world });
checkSave(currentSave, "current");
check(JSON.stringify(currentSave.updatedTeamRosters) === JSON.stringify(Object.fromEntries(teams.map((team) => [team.id, world.rosters[team.id]]))), "current: rosterele ≠ lumea editată");

// Draft new: un agent liber pe mid, un jucător din altă echipă pe adc.
const draftFa = world.freeAgentIds.map((id) => getPlayerById(id)!).find((p) => p.role === "mid")!;
const adcOwner = teams.find((team) => team.id !== userTeam.id && team.region !== "lck")!;
const draftSelection: Record<Role, string> = { ...world.rosters[userTeam.id], mid: draftFa.id, adc: world.rosters[adcOwner.id].adc };
const draftSave = buildDraftSave({ region: "lck", teamSlug: userTeam.slug, selection: draftSelection, settings: { ...DEFAULT_GAME_SETTINGS, leagueRosters: "custom" }, world });
checkSave(draftSave, "draft");
check(draftSave.updatedTeamRosters[adcOwner.id].adc === world.rosters[userTeam.id].adc, "draft: schimbul direct pe adc");
check(draftSave.freeAgentPlayerIds.includes(world.rosters[userTeam.id].mid), "draft: mid-ul plecat nu e agent liber");

// ─── 3. Split-ul ─────────────────────────────────────────────────────────────

let splitLine = "split sărit (--no-split)";
if (SPLIT) {
  store.clear();
  registerCustomTeam(undefined);
  store.set("rift-draft-save", JSON.stringify(draftSave));
  invalidateStorageCache("rift-draft-save");
  const save = draftSave;

  const state: SeriesState = {};
  const simulate = (series: { id: string }, meta: ReturnType<typeof getSeriesMeta> | undefined) => {
    const { result } = simulateAiVsAiSeries(createInitialSeries(series.id, "__none__", meta), save);
    check(Boolean(result), `${series.id}: fără rezultat`);
    state[series.id] = { ...(result as object), completedAt: 0, resolution: "simulated" } as SeriesState[string];
  };
  const region = "lck";
  const format = getLeagueFormat(region, "current");
  const schedule = buildRoundRobinSchedule(region, format.regularSeason.legs);
  for (const series of schedule) simulate(series, getSeriesMeta(series));
  const seeds = buildStandings(region, schedule, state, "current").slice(0, format.bracket.teams).map((row) => row.team.slug);
  for (let guard = 0; guard < 20; guard += 1) {
    const matches = resolveBracket(region, format, seeds, state);
    const round = getCurrentPlayoffRound(format, matches);
    if (round === null) break;
    for (const match of matches) if (match.template.round === round && match.series && !match.result) simulate(match.series, getSeriesMeta(match.series));
  }
  const champion = getPlayoffChampionSlug(format, resolveBracket(region, format, seeds, state));
  check(Boolean(champion), "lck: playoff fără campioană");
  // Liga userului e în `rift-series-state` (ca în joc), apoi celelalte ligi prin calea worker-ului.
  store.set("rift-series-state", JSON.stringify(state));
  invalidateStorageCache("rift-series-state");
  let otherSeries = 0;
  while (simulateNextOtherLeagueSeries(region, save)) otherSeries += 1;

  const slugOf = new Map(teams.map((team) => [team.id, team.slug]));
  const expectedSlug = new Map<string, string>();
  for (const [teamId, roster] of Object.entries(save.updatedTeamRosters)) for (const role of ROLE_ORDER) expectedSlug.set(roster[role], slugOf.get(teamId) ?? teamId);
  const log = readGameLog();
  const wrong = log.filter((row) => expectedSlug.get(row.playerId) !== row.teamSlug);
  check(log.length > 0 && wrong.length === 0, `jurnal: ${wrong.length} din ${log.length} rânduri cu jucătorul în altă echipă (${wrong.slice(0, 3).map((row) => `${row.playerId}@${row.teamSlug}`).join(", ")})`);
  const movedPlaying = new Set(log.filter((row) => getPlayerById(row.playerId)?.teamId !== teams.find((team) => team.slug === row.teamSlug)?.id).map((row) => row.playerId)).size;
  const leaguesDone = new Set(Object.keys(JSON.parse(store.get("rift-series-state") ?? "{}")).map((id) => splitSeriesTeamSlugs(id)?.left).filter(Boolean).map((slug) => teams.find((team) => team.slug === slug)?.region)).size;
  splitLine = `split: LCK ${schedule.length} serii + playoff (campioana ${champion}), alte ligi ${otherSeries} serii prin worker, ${leaguesDone} ligi; jurnal ${log.length} rânduri, ${movedPlaying} jucători joacă în altă echipă decât cea reală`;
}

console.log(
  `mutări: ${valid} valide (${swaps} schimburi între echipe, ${signings} agenți liberi aduși), ${rejected} respinse (al 3-lea import); ${changedTeams} echipe schimbate\n` +
    `blocare: ${blockedFound || "—"}\n` +
    `salvare: lumea reală explicită identică în ${identical} cazuri; current și draft new verificate\n` +
    splitLine,
);
if (failures.length) {
  console.error(`\nleague-editor: ${failures.length} probleme`);
  [...new Set(failures)].slice(0, 40).forEach((message) => console.error(`  ${message}`));
  process.exit(1);
}
console.log(`\nleague-editor: ok · ${((Date.now() - started) / 1000).toFixed(0)}s`);
