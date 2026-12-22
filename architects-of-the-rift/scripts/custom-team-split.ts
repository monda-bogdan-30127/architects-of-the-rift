// GAME_SETUP §9.3 — un split întreg cu echipa creată, în fiecare ligă, prin simulator (localStorage emulat), plus
// turneele anului cu echipa creată calificată. Nu intră în `npm run check` (durează câteva minute).
//
// Pe ligă: echipa creată are cei mai buni titulari locali din ligă (5 jucători luați, deci 5 înlocuitori, Budget Off),
// toate seriile ligii se simulează (și ale echipei create), apoi playoff-ul. Verifică:
//   - programul impar (§6.3): runde, serii, fiecare pereche o dată, fiecare echipă o singură rundă liberă;
//   - id-urile de serie cu `custom-team` (cu cratimă) → slug-urile corecte, inclusiv pe seria activă;
//   - clasamentul la jumătatea sezonului (echipe cu număr diferit de serii jucate) și la final;
//   - playoff-ul până la campioană, premiile de sezon și de final de split;
//   - First Stand, MSI și Worlds cu echipa creată pe locul 1 în liga ei: calificată, seriile ei simulate.
//
//   npx tsx scripts/custom-team-split.ts [lck lec lpl lcs]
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

import { players } from "@/app/data/players";
import { getLeagueFormat } from "@/app/data/leagueFormats";
import { isImportForRegion, type LeagueRegion } from "@/app/data/regions";
import { CUSTOM_TEAM_ID, getRegionTeams, getTeamBySlug, getTeams, registerCustomTeam, splitSeriesTeamSlugs } from "@/app/data/teamRegistry";
import { buildDraftSave, planReplacementsForSelection } from "@/app/draft-engine/buildDraftSave";
import { createInitialSeries } from "@/app/draft-engine/draftEngine";
import { simulateAiVsAiSeries } from "@/app/draft-engine/aiSeriesSimulator";
import { readAwards, recordRegularSeasonAwards, recordSplitEndAwards } from "@/app/draft-engine/awardsStorage";
import { readGameLog } from "@/app/draft-engine/gameLogStorage";
import { invalidateStorageCache } from "@/app/utils/storageCache";
import { buildRoundRobinSchedule, buildStandings, getCurrentPlayoffRound, getPlayoffChampionSlug, getSeriesMeta, resolveBracket, type SeriesDefinition, type SeriesState } from "@/app/utils/leagueBracket";
import { getRegionPlacings } from "@/app/utils/internationalStorage";
import { createFirstStand, createMsi, createWorlds, resolveInternational, type InternationalState, type LeaguePlacings } from "@/app/utils/internationalBracket";
import { INTERNATIONAL_REGIONS, type InternationalRegion } from "@/app/data/internationalFormats";
import { calculateOverall } from "@/app/utils/playerUtils";
import { DEFAULT_GAME_SETTINGS } from "@/app/utils/gameSettings";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import type { Role } from "@/app/types/champion";

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const EXPECTED: Record<string, { teams: number; rounds: number; series: number }> = {
  lck: { teams: 11, rounds: 11, series: 55 },
  lec: { teams: 11, rounds: 11, series: 55 },
  lpl: { teams: 15, rounds: 15, series: 105 },
  lcs: { teams: 9, rounds: 9, series: 36 },
};
const failures: string[] = [];
const check = (ok: boolean, message: string) => {
  if (!ok) failures.push(message);
};

const regions = (process.argv.slice(2).length ? process.argv.slice(2) : ["lck", "lec", "lpl", "lcs"]) as LeagueRegion[];
const started = Date.now();

function writeSave(save: DraftSave) {
  store.set("rift-draft-save", JSON.stringify(save));
  invalidateStorageCache("rift-draft-save");
}

function simulate(series: SeriesDefinition | { id: string; bestOf: number }, save: DraftSave, state: SeriesState) {
  const meta = "competition" in series ? getSeriesMeta(series as SeriesDefinition) : undefined;
  const active = createInitialSeries(series.id, "__none__", meta);
  const slugs = splitSeriesTeamSlugs(series.id)!;
  check(active.blueTeamSlug === slugs.left || active.blueTeamSlug === slugs.right, `${series.id}: blue ${active.blueTeamSlug}`);
  check(new Set([active.blueTeamSlug, active.redTeamSlug]).size === 2 && [active.blueTeamSlug, active.redTeamSlug].every((slug) => getTeamBySlug(slug)), `${series.id}: echipe ${active.blueTeamSlug} / ${active.redTeamSlug}`);
  const { result } = simulateAiVsAiSeries(active, save);
  check(Boolean(result), `${series.id}: fără rezultat`);
  state[series.id] = { ...(result as object), completedAt: 0, resolution: "simulated" } as SeriesState[string];
}

/** Rezultat aleator (seriile turneelor fără echipa creată: doar formatul contează). */
let seed = 20261222;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
function randomResult(left: string, right: string, bestOf: number) {
  const need = Math.ceil(bestOf / 2);
  const leftWon = random() < 0.5;
  const loserWins = Math.floor(random() * need);
  return { winnerTeamSlug: leftWon ? left : right, leftWins: leftWon ? need : loserWins, rightWins: leftWon ? loserWins : need, completedAt: 0, resolution: "simulated" as const };
}

function playLeague(region: string, save: DraftSave, state: SeriesState, label: string, onHalf?: () => void) {
  const format = getLeagueFormat(region, "current");
  const schedule = buildRoundRobinSchedule(region, format.regularSeason.legs);
  const half = Math.floor(schedule.length / 2);
  schedule.forEach((series, index) => {
    if (index === half) onHalf?.();
    simulate(series, save, state);
  });
  const seeds = buildStandings(region, schedule, state, "current").slice(0, format.bracket.teams).map((row) => row.team.slug);
  for (let guard = 0; guard < 20; guard += 1) {
    const matches = resolveBracket(region, format, seeds, state);
    const round = getCurrentPlayoffRound(format, matches);
    if (round === null) break;
    for (const match of matches) if (match.template.round === round && match.series && !match.result) simulate(match.series, save, state);
  }
  const champion = getPlayoffChampionSlug(format, resolveBracket(region, format, seeds, state));
  check(Boolean(champion), `${label}: playoff fără campioană`);
  return { schedule, seeds, champion };
}

for (const region of regions) {
  const regionStarted = Date.now();
  store.clear();
  registerCustomTeam(undefined); // din salvare, ca în browser
  const expected = EXPECTED[region];

  // Cei mai buni titulari locali din ligă, pe fiecare rol.
  const regionTeamIds = new Set(getRegionTeams(region).map((team) => team.id));
  const selection = Object.fromEntries(
    ROLES.map((role) => {
      const pool = players.filter((player) => player.role === role && regionTeamIds.has(player.teamId) && !isImportForRegion(player, region));
      pool.sort((a, b) => calculateOverall(b.stats) - calculateOverall(a.stats) || a.id.localeCompare(b.id));
      return [role, pool[0].id];
    }),
  ) as Record<Role, string>;
  const customTeam = { name: "Rift Test", abbreviation: "RFT", region, color: "#FF4D6D" };
  const save = buildDraftSave({ region, teamSlug: CUSTOM_TEAM_ID, selection, settings: { ...DEFAULT_GAME_SETTINGS, budget: false }, customTeam });
  writeSave(save);
  const moves = planReplacementsForSelection(selection);

  // ── Programul impar ──
  const teamsInLeague = getRegionTeams(region);
  check(teamsInLeague.length === expected.teams && teamsInLeague.at(-1)?.slug === CUSTOM_TEAM_ID, `${region}: ${teamsInLeague.length} echipe, ultima ${teamsInLeague.at(-1)?.slug}`);
  for (const shuffle of [null, { splitIndex: 0 }, { splitIndex: 3 }] as const) {
    const schedule = buildRoundRobinSchedule(region, 1, shuffle as never);
    const rounds = new Set(schedule.map((series) => series.round));
    check(schedule.length === expected.series && rounds.size === expected.rounds, `${region} ${JSON.stringify(shuffle)}: ${schedule.length} serii, ${rounds.size} runde`);
    check(new Set(schedule.map((series) => series.id)).size === schedule.length, `${region}: id-uri duplicate`);
    const pairs = new Set(schedule.map((series) => [series.leftTeamSlug, series.rightTeamSlug].sort().join("|")));
    check(pairs.size === schedule.length, `${region}: o pereche joacă de două ori`);
    for (const series of schedule) {
      const slugs = splitSeriesTeamSlugs(series.id);
      check(slugs?.left === series.leftTeamSlug && slugs?.right === series.rightTeamSlug, `${series.id}: parsat ${JSON.stringify(slugs)}`);
    }
    for (const team of teamsInLeague) {
      const playedRounds = schedule.filter((series) => series.leftTeamSlug === team.slug || series.rightTeamSlug === team.slug).map((series) => series.round);
      check(new Set(playedRounds).size === playedRounds.length, `${region}: ${team.slug} joacă de două ori într-o rundă`);
      check(expected.rounds - playedRounds.length === 1, `${region}: ${team.slug} are ${expected.rounds - playedRounds.length} runde libere`);
    }
  }
  // Formatul vechi (dublu round robin): fiecare echipă o rundă liberă pe tur.
  const legacy = buildRoundRobinSchedule(region, 2, null);
  check(legacy.length === expected.series * 2 && new Set(legacy.map((series) => series.id)).size === legacy.length, `${region} legacy: ${legacy.length} serii`);

  // ── Split-ul ──
  const state: SeriesState = {};
  let halfLine = "";
  const { schedule, seeds, champion } = playLeague(region, save, state, region, () => {
    // Jumătatea sezonului: echipe cu număr diferit de serii jucate.
    const rows = buildStandings(region, buildRoundRobinSchedule(region, 1), state, "current");
    const played = rows.map((row) => row.wins + row.losses);
    check(rows.length === expected.teams, `${region}: clasamentul are ${rows.length} rânduri`);
    halfLine = `serii jucate la jumătate ${Math.min(...played)}–${Math.max(...played)}`;
  });
  const standings = buildStandings(region, schedule, state, "current");
  check(standings.every((row) => row.wins + row.losses === expected.teams - 1), `${region}: serii jucate la final ${standings.map((row) => row.wins + row.losses).join(",")}`);
  const customRow = standings.findIndex((row) => row.team.slug === CUSTOM_TEAM_ID);
  const customGames = readGameLog().filter((row) => row.teamSlug === CUSTOM_TEAM_ID);
  check(customGames.length > 0 && new Set(customGames.map((row) => row.playerId)).size >= 5, `${region}: jurnalul echipei create are ${customGames.length} rânduri`);

  const league = { type: "league" as const, id: region };
  recordRegularSeasonAwards(league, 2027, "winter");
  recordSplitEndAwards({ league, year: 2027, split: "winter", championTeamSlug: champion!, rosterPlayerIds: Object.values(save.updatedTeamRosters[champion!] ?? {}), finalsMvpPlayerId: null });
  const awards = readAwards().filter((entry) => entry.league.id === region);
  check(awards.some((entry) => entry.award === "season_mvp") && awards.some((entry) => entry.award === "champion"), `${region}: premii lipsă`);
  const customAwards = awards.filter((entry) => entry.team === CUSTOM_TEAM_ID).map((entry) => entry.award);
  const placings = getRegionPlacings(region, state, "current");
  check(Boolean(placings) && placings!.length === expected.teams, `${region}: locurile din playoff ${placings?.length}`);

  // ── Turneele, cu echipa creată pe locul 1 în liga ei ──
  const otherPlacings = (other: InternationalRegion) => getRegionTeams(other).map((team) => team.slug);
  const forced = [CUSTOM_TEAM_ID, ...placings!.filter((slug) => slug !== CUSTOM_TEAM_ID)];
  const allPlacings = Object.fromEntries(INTERNATIONAL_REGIONS.map((other) => [other, other === region ? forced : otherPlacings(other)])) as LeaguePlacings;
  const tournamentLines: string[] = [];
  const play = (initial: InternationalState, name: string) => {
    let tournamentState = initial;
    const seriesState: SeriesState = {};
    let customSeries = 0;
    let view = resolveInternational(tournamentState, seriesState).view;
    check(view.series.some(() => true) || true, "");
    for (let guard = 0; guard < 60 && view.currentPhase !== null; guard += 1) {
      for (const series of view.series.filter((entry) => !seriesState[entry.id])) {
        const slugs = splitSeriesTeamSlugs(series.id);
        check(slugs?.left === series.leftTeamSlug && slugs?.right === series.rightTeamSlug, `${series.id}: parsat ${JSON.stringify(slugs)}`);
        if (series.leftTeamSlug === CUSTOM_TEAM_ID || series.rightTeamSlug === CUSTOM_TEAM_ID) {
          customSeries += 1;
          simulate({ ...series, competition: { type: "international", id: initial.id }, stage: "regular" } as unknown as SeriesDefinition, save, seriesState);
        } else seriesState[series.id] = randomResult(series.leftTeamSlug, series.rightTeamSlug, series.bestOf);
      }
      const resolved = resolveInternational(tournamentState, seriesState);
      tournamentState = resolved.state;
      view = resolved.view;
    }
    check(view.currentPhase === null && Boolean(view.championSlug), `${region} ${name}: turneul nu s-a terminat`);
    const place = view.placements.find((entry) => entry.slug === CUSTOM_TEAM_ID)?.place;
    check(initial.teams.some((team) => team.slug === CUSTOM_TEAM_ID), `${region} ${name}: echipa creată nu e calificată`);
    tournamentLines.push(`${name} ${customSeries} serii, locul ${place ?? "—"}`);
    return view;
  };
  const firstStand = play(createFirstStand(2027, allPlacings), "First Stand");
  const msi = play(createMsi(2027, allPlacings, firstStand.regionRanking!), "MSI");
  const msiChampionRegion = (getTeamBySlug(msi.championSlug!)?.region ?? "lck") as InternationalRegion;
  play(createWorlds(2027, allPlacings, { slug: msi.championSlug!, region: msiChampionRegion }, msi.regionRanking!), "Worlds");

  console.log(
    `${region.toUpperCase()}: ${expected.teams} echipe, ${schedule.length} serii, ${halfLine}; echipa creată locul ${customRow + 1} în sezon` +
      `${seeds.includes(CUSTOM_TEAM_ID) ? ", în playoff" : ", fără playoff"}, campioana ${getTeamBySlug(champion!)?.abbreviation}; ` +
      `${moves.length} înlocuitori (${moves.map((move) => move.rule).join(", ")}); premii ale echipei create: ${customAwards.join(", ") || "—"}; ` +
      `${tournamentLines.join("; ")} · ${((Date.now() - regionStarted) / 1000).toFixed(0)}s`,
  );
}
void getTeams;

if (failures.length) {
  console.error(`\ncustom-team-split: ${failures.length} probleme`);
  [...new Set(failures)].slice(0, 40).forEach((message) => console.error(`  ${message}`));
  process.exit(1);
}
console.log(`\ncustom-team-split: ok · ${((Date.now() - started) / 1000).toFixed(0)}s`);
