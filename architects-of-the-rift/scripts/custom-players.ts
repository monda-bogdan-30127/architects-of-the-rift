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
//   3. §D.3: 24 de jucători creați (stats 10–99, toate rolurile): cazurile neatinse în ±1; trait-urile automate și cele
//      alese manual respectă regulile (rolurile, excluderile, familia, maximum 3).
//   4. §C.3: biblioteca în Setup (agenți liberi în registru), salvarea (copia, `debutYear`), registrul din salvare și
//      calea worker-ului, apoi un an întreg (Winter, Spring, Summer) cu 3 jucători creați în echipe AI din LCK și unul în
//      echipa userului: LCK serie cu serie (cu playoff), celelalte ligi prin calea worker-ului, Rookie of the Year.
//
//   npx tsx scripts/custom-players.ts [--quick] [--no-year]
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

import { champions } from "@/app/data/champions";
import { getBaselinePlayers } from "@/app/data/players";
import { getPhaseStrengthOf } from "@/app/draft-engine/matchSimulationUtils";
import type { Role } from "@/app/types/champion";
import type { Player, PlayerStats } from "@/app/types/player";
import { STAT_KEYS, maxStatError, searchProfile } from "@/app/utils/customPlayerSeed";
import {
  buildCareerCustomPlayer,
  buildCareerCustomPlayers,
  buildCustomPlayer,
  CUSTOM_PLAYERS_KEY,
  customPlayersOfSave,
  isCustomPlayerId,
  masteryPool,
  type CustomGrade,
  type CustomPlayerDefinition,
} from "@/app/utils/customPlayers";
import { calculateOverall } from "@/app/utils/playerUtils";
import { getPlayerById, getPlayers, registerCustomPlayers } from "@/app/data/playerRegistry";
import { players as staticPlayers } from "@/app/data/players";
import { teams } from "@/app/data/teams";
import { LEAGUE_REGIONS } from "@/app/data/regions";
import { getLeagueFormat } from "@/app/data/leagueFormats";
import { buildDraftSave, getBaseFreeAgentIds, getBaseRosters } from "@/app/draft-engine/buildDraftSave";
import { createInitialSeries } from "@/app/draft-engine/draftEngine";
import { simulateAiVsAiSeries } from "@/app/draft-engine/aiSeriesSimulator";
import { simulateNextOtherLeagueSeries } from "@/app/draft-engine/otherLeaguesSim";
import { archiveGameLog, readGameLog } from "@/app/draft-engine/gameLogStorage";
import { readAwards, recordRookieOfTheYear } from "@/app/draft-engine/awardsStorage";
import { invalidateStorageCache } from "@/app/utils/storageCache";
import { DEFAULT_GAME_SETTINGS } from "@/app/utils/gameSettings";
import { FIRST_SPLIT_YEAR, getCurrentSplitInfo, incrementSplit } from "@/app/utils/splitHistoryStorage";
import { buildRoundRobinSchedule, buildStandings, getCurrentPlayoffRound, getPlayoffChampionSlug, getSeriesMeta, resolveBracket, type SeriesState } from "@/app/utils/leagueBracket";
import { getBaseWorld, movePlayer } from "@/app/utils/leagueEditor";
import { customizableTraits, manualTraitList, manualTraitsPerFamily, sanitizeManualTraits } from "@/app/utils/customPlayerTraits";
import { isTraitAllowedOnRole, MAX_PLAYER_TRAITS, MAX_TRAITS_PER_FAMILY, PLAYER_TRAIT_INFO, type PlayerTraitFamily } from "@/app/types/playerTraits";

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

// ─── 3. 24 de jucători creați ────────────────────────────────────────────────
console.log("\n3. 24 de jucători creați");
const NAMES = ["Valkyr", "Nightjar", "Orbit", "Kestrel", "Halcyon", "Rune", "Ember", "Quill", "Talon", "Vesper", "Cinder", "Moth", "Arclight", "Juniper", "Solace", "Drift", "Lumen", "Basalt", "Fable", "Wisp", "Cobalt", "Sable", "Tundra", "Zephyr"];
const library: CustomPlayerDefinition[] = NAMES.map((name, i) => {
  const role = ROLES[i % 5];
  const masteries = randomMasteries(role);
  // Primii 4 (pe care îi punem în LCK): coreeni și profiluri echilibrate; restul: stats 10–99 aleatoare.
  const target = i < 4 ? spreadStats() : randomStats();
  const { seed, primaryAdjustments } = searchProfile(role, masteryPool(masteries), target);
  const definition: CustomPlayerDefinition = { id: `custom-lib${String(i).padStart(2, "0")}`, name, role, nationalities: i < 4 ? ["KR"] : [pick(["RO", "DK", "US", "BR", "FR", "VN", "CN"])], targetStats: target, seed, primaryAdjustments, masteries, createdAt: i };
  return definition;
});
// Câțiva cu trait-uri alese manual (CUSTOMIZE): o listă aleatoare, curățată de reguli.
for (const definition of library.filter((_, i) => i % 3 === 1)) {
  const options = customizableTraits(definition.role);
  definition.manualTraits = sanitizeManualTraits(definition.role, [...options].sort(() => random() - 0.5).slice(0, 5));
}
const builtLibrary = library.map((definition) => buildCareerCustomPlayer(definition));
const unreachable = builtLibrary.flatMap((player, i) => {
  const target = library[i].targetStats;
  const off = STAT_KEYS.filter((key) => Math.abs(player.stats[key] - target[key]) > 1);
  return off.length ? [`${player.name} (${player.role}): ${off.map((key) => `${key.toUpperCase()} ${target[key]} → ${player.stats[key]}`).join(", ")}`] : [];
});
console.log(`  în ±1: ${24 - unreachable.length}/24; neatinse: ${unreachable.length ? "" : "niciunul"}`);
unreachable.forEach((line) => console.log(`    ${line}`));

/** Regulile unei liste de trait-uri: rolurile, excluderile, cel mult 3, cel mult `perFamily(familie)` pe familie. */
function traitProblems(player: Player, perFamily: (family: PlayerTraitFamily) => number): string[] {
  const problems: string[] = [];
  const ids = player.traits.map((trait) => trait.id);
  if (ids.length > MAX_PLAYER_TRAITS) problems.push(`${ids.length} trait-uri`);
  for (const id of ids) {
    if (!isTraitAllowedOnRole(id, player.role)) problems.push(`${id} pe ${player.role}`);
    if (PLAYER_TRAIT_INFO[id].excludes.some((other) => ids.includes(other))) problems.push(`${id} cu o excludere`);
  }
  const families = new Map<string, number>();
  for (const id of ids) families.set(PLAYER_TRAIT_INFO[id].family, (families.get(PLAYER_TRAIT_INFO[id].family) ?? 0) + 1);
  for (const [family, count] of families) if (count > perFamily(family as PlayerTraitFamily)) problems.push(`${count} din ${family}`);
  return problems;
}
let manualCount = 0;
let autoWithTraits = 0;
builtLibrary.forEach((player, i) => {
  const manual = library[i].manualTraits;
  if (manual) {
    manualCount += 1;
    if (player.traits.some((trait) => trait.source !== "manual") || player.traits.length !== manual.length) fail(`${player.name}: trait-urile manuale nu s-au păstrat`);
    traitProblems(player, manualTraitsPerFamily).forEach((problem) => fail(`${player.name} (manual): ${problem}`));
  } else {
    if (player.traits.length) autoWithTraits += 1;
    if (player.traits.some((trait) => trait.source !== "derived")) fail(`${player.name}: trait automat cu altă sursă`);
    traitProblems(player, () => MAX_TRAITS_PER_FAMILY).forEach((problem) => fail(`${player.name} (automat): ${problem}`));
  }
});
// Regulile de alegere: o listă imposibilă se curăță.
for (const role of ROLES) {
  const options = customizableTraits(role);
  const cleaned = sanitizeManualTraits(role, [...options, ...options]);
  const probe = { ...builtLibrary[0], role, traits: manualTraitList(cleaned) } as Player;
  traitProblems(probe, manualTraitsPerFamily).forEach((problem) => fail(`curățarea pe ${role}: ${problem}`));
  if (cleaned.length > MAX_PLAYER_TRAITS) fail(`curățarea pe ${role}: ${cleaned.length}`);
}
const jungleMacro = sanitizeManualTraits("jungle", ["shotcaller", "topside_jungler", "follower", "botside_jungler"]);
if (jungleMacro.join() !== "shotcaller,topside_jungler") fail(`excepția Macro la jungler: ${jungleMacro.join(", ")}`);
const midMacro = sanitizeManualTraits("mid", ["shotcaller", "follower"]);
if (midMacro.join() !== "shotcaller") fail(`Macro la mid: ${midMacro.join(", ")}`);
console.log(`  trait-uri: ${manualCount} cu listă manuală (reguli ok), ${autoWithTraits}/${24 - manualCount} automați au cel puțin un trait`);

// ─── 4. În carieră ───────────────────────────────────────────────────────────
console.log("\n4. În carieră");
const withYear = !process.argv.includes("--no-year");
store.set(CUSTOM_PLAYERS_KEY, JSON.stringify(library));
invalidateStorageCache();
// Setup (fără salvare): biblioteca e în registru, ca agenți liberi.
const fa = new Set(getBaseFreeAgentIds());
if (!library.every((definition) => getPlayerById(definition.id)?.teamId === "free-agent" && fa.has(definition.id))) fail("Setup: jucătorii din bibliotecă nu sunt agenți liberi în registru");
if (getPlayers().length !== staticPlayers.length + 24) fail(`Setup: registrul are ${getPlayers().length} jucători`);
const realSave = buildDraftSave({ region: "lck", teamSlug: "t1", selection: getBaseRosters()["t1"], settings: DEFAULT_GAME_SETTINGS });
if ("customPlayers" in realSave) fail("salvarea fără bibliotecă are customPlayers");

const lckTeams = teams.filter((team) => team.region.toLowerCase() === "lck");
const userTeam = lckTeams[0];
const aiTeams = lckTeams.slice(1, 4);
let world = getBaseWorld();
aiTeams.forEach((team, i) => (world = movePlayer(world, library[i + 1].id, { teamId: team.id, role: library[i + 1].role })));
const userSelection = { ...world.rosters[userTeam.id], [library[0].role]: library[0].id } as Record<Role, string>;
const save = buildDraftSave({ region: "lck", teamSlug: userTeam.slug, selection: userSelection, settings: { ...DEFAULT_GAME_SETTINGS, leagueRosters: "custom" }, world, customPlayers: library });
const placedIds = library.slice(0, 4).map((definition) => definition.id);
const debuts = (save.customPlayers ?? []).filter((definition) => definition.debutYear !== undefined).map((definition) => definition.id);
if (save.customPlayers?.length !== 24) fail(`salvarea: ${save.customPlayers?.length} jucători creați`);
if (debuts.sort().join() !== [...placedIds].sort().join()) fail(`debutYear: ${debuts.join(", ")}`);
if (!placedIds.every((id) => Object.values(save.updatedTeamRosters).some((roster) => Object.values(roster).includes(id)))) fail("salvarea: un jucător creat lipsește din echipe");
console.log(`  salvarea: ${save.customPlayers?.length} jucători creați copiați (${JSON.stringify(save.customPlayers).length} caractere), debutYear la ${debuts.length}: ${aiTeams.map((team, i) => `${library[i + 1].name}@${team.slug}`).join(", ")}, ${library[0].name}@${userTeam.slug} (user)`);

store.set("rift-draft-save", JSON.stringify(save));
// O modificare în bibliotecă după start nu atinge cariera.
store.set(CUSTOM_PLAYERS_KEY, JSON.stringify(library.map((definition) => ({ ...definition, name: `${definition.name} X` }))));
invalidateStorageCache();
if (getPlayerById(library[0].id)?.name !== library[0].name) fail("cariera: registrul citește biblioteca, nu salvarea");
if (getPlayerById(library[1].id)?.debutYear !== FIRST_SPLIT_YEAR) fail("cariera: debutYear lipsă în registru");
// Calea worker-ului: aceiași jucători, construiți din salvarea din snapshot.
const workerPlayers = buildCareerCustomPlayers(customPlayersOfSave(JSON.parse(store.get("rift-draft-save")!)));
const same = workerPlayers.every((player) => JSON.stringify({ ...player, image: "" }) === JSON.stringify({ ...getPlayerById(player.id)!, image: "" }));
if (!same) fail("worker: jucătorii din snapshot diferă de cei din registru");
// O salvare veche (fără customPlayers): niciun jucător creat.
store.set("rift-draft-save", JSON.stringify(realSave));
invalidateStorageCache();
if (getPlayers().length !== staticPlayers.length) fail("salvare veche: registrul are jucători creați");
store.set("rift-draft-save", JSON.stringify(save));
invalidateStorageCache();
console.log(`  registrul: din salvare (biblioteca schimbată după start nu contează), worker identic, salvarea veche fără jucători creați`);

if (withYear) {
  const yearStarted = Date.now();
  const lines: string[] = [];
  for (let splitIndex = 0; splitIndex < 3; splitIndex += 1) {
    const { year, split } = getCurrentSplitInfo();
    const state: SeriesState = {};
    const simulate = (id: string, meta: ReturnType<typeof getSeriesMeta> | undefined) => {
      const { result } = simulateAiVsAiSeries(createInitialSeries(id, "__none__", meta), save);
      if (!result) fail(`${id}: fără rezultat`);
      state[id] = { ...(result as object), completedAt: 0, resolution: "simulated" } as SeriesState[string];
    };
    const format = getLeagueFormat("lck", "current");
    const schedule = buildRoundRobinSchedule("lck", format.regularSeason.legs);
    for (const series of schedule) simulate(series.id, getSeriesMeta(series));
    const seeds = buildStandings("lck", schedule, state, "current").slice(0, format.bracket.teams).map((row) => row.team.slug);
    for (let guard = 0; guard < 20; guard += 1) {
      const matches = resolveBracket("lck", format, seeds, state);
      const round = getCurrentPlayoffRound(format, matches);
      if (round === null) break;
      for (const match of matches) if (match.template.round === round && match.series && !match.result) simulate(match.series.id, getSeriesMeta(match.series));
    }
    const champion = getPlayoffChampionSlug(format, resolveBracket("lck", format, seeds, state));
    store.set("rift-series-state", JSON.stringify(state));
    invalidateStorageCache("rift-series-state");
    // Celelalte ligi: ca în worker (registrul primește jucătorii din salvare explicit).
    registerCustomPlayers(workerPlayers);
    let other = 0;
    while (simulateNextOtherLeagueSeries("lck", save)) other += 1;
    registerCustomPlayers(undefined);

    const log = readGameLog();
    const slugOf = new Map(teams.map((team) => [team.id, team.slug]));
    const expected = new Map<string, string>();
    for (const [teamId, roster] of Object.entries(save.updatedTeamRosters)) for (const id of Object.values(roster)) expected.set(id, slugOf.get(teamId) ?? teamId);
    const games = placedIds.map((id) => log.filter((row) => row.playerId === id));
    games.forEach((rows, i) => {
      if (!rows.length) fail(`${split} ${year}: ${library[i].name} n-a jucat`);
      if (rows.some((row) => row.teamSlug !== expected.get(placedIds[i]))) fail(`${split} ${year}: ${library[i].name} în altă echipă`);
    });
    const wrong = log.filter((row) => expected.get(row.playerId) !== row.teamSlug).length;
    if (wrong) fail(`${split} ${year}: ${wrong} rânduri cu jucătorul în altă echipă`);
    lines.push(`  ${split} ${year}: LCK ${schedule.length} serii + playoff (campioana ${champion}), alte ligi ${other} serii; jocuri: ${placedIds.map((id, i) => `${library[i].name} ${games[i].length}`).join(", ")}`);

    archiveGameLog();
    if (split === "summer") for (const region of LEAGUE_REGIONS) recordRookieOfTheYear({ type: "league", id: region }, year);
    incrementSplit();
    store.delete("rift-series-state");
    invalidateStorageCache();
  }
  lines.forEach((line) => console.log(line));
  const rookies = readAwards().filter((award) => award.award === "rookie_of_the_year");
  console.log(`  Rookie of the Year: ${rookies.map((award) => `${award.league.id.toUpperCase()} ${getPlayerById(award.playerId)?.name ?? award.playerId}${isCustomPlayerId(award.playerId) ? " (creat)" : ""}`).join(", ") || "—"} · ${((Date.now() - yearStarted) / 1000).toFixed(0)}s`);
  if (!rookies.some((award) => award.league.id === "lck")) fail("Rookie of the Year LCK lipsă");
}

console.log(failed ? "\nFAIL" : "\nok");
process.exit(failed ? 1 : 0);
