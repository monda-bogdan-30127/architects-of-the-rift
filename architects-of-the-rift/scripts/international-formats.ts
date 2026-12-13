// INTERNATIONALS §4.5 — testul formatelor internaționale, fără draft: 300 de ani la rând, fiecare cu playoff-urile
// celor 4 ligi (rezultate aleatoare), First Stand, MSI și Worlds. Verifică numărul de echipe pe etapă, că nicio echipă
// nu joacă de două ori în aceeași rundă, calificările, Swiss-ul (8/8, 2/3/3, Bo1/Bo3), locurile de la Worlds și că
// tragerile la sorți se refac identic din rezultate (reîncărcare). Raportează meciurile între echipe din aceeași
// regiune în runda 1 din Swiss (ținta 0) și în sferturi.
//
//   npx tsx scripts/international-formats.ts [--years 300]

import { teams } from "../app/data/teams";
import { getLeagueFormat } from "../app/data/leagueFormats";
import {
  FIRST_STAND,
  INTERNATIONAL_REGIONS,
  MSI,
  SWISS_FORMAT,
  WORLDS,
  type InternationalRegion,
} from "../app/data/internationalFormats";
import { resolveBracket, type SeriesDefinition, type SeriesState } from "../app/utils/leagueBracket";
import {
  createFirstStand,
  createMsi,
  createRng,
  createWorlds,
  getLeaguePlacings,
  getPlayableSeries,
  regionQualifiers,
  resolveInternational,
  swissBestOf,
  type InternationalState,
  type InternationalView,
  type LeaguePlacings,
} from "../app/utils/internationalBracket";

const yearsArg = process.argv.indexOf("--years");
const YEARS = yearsArg >= 0 ? Number(process.argv[yearsArg + 1]) : 300;

const failures: string[] = [];
const fail = (context: string, message: string) => {
  if (failures.length < 50) failures.push(`${context}: ${message}`);
  else if (failures.length === 50) failures.push("… (more failures omitted)");
};
const check = (condition: boolean, context: string, message: string) => {
  if (!condition) fail(context, message);
};

const regionBySlug = new Map(teams.map((team) => [team.slug, team.region as InternationalRegion]));

function randomResult(series: SeriesDefinition, rng: () => number) {
  const need = Math.ceil(series.bestOf / 2);
  const loserWins = Math.floor(rng() * need);
  const leftWon = rng() < 0.5;
  return {
    winnerTeamSlug: leftWon ? series.leftTeamSlug : series.rightTeamSlug,
    leftWins: leftWon ? need : loserWins,
    rightWins: leftWon ? loserWins : need,
    completedAt: 0,
    resolution: "simulated" as const,
  };
}

const shuffle = <T,>(items: T[], rng: () => number) => {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(rng() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
};

/** Playoff-ul unei ligi cu sezonul regulat amestecat și rezultate aleatoare → locurile din §4.1. */
function leaguePlacings(region: InternationalRegion, rng: () => number, context: string): string[] {
  const format = getLeagueFormat(region);
  const seeds = shuffle(
    teams.filter((team) => team.region === region).map((team) => team.slug),
    rng,
  );
  const state: SeriesState = {};
  for (let guard = 0; guard < 50; guard += 1) {
    const matches = resolveBracket(region, format, seeds, state);
    const open = matches.filter((match) => match.series && !match.result);
    if (open.length === 0) break;
    for (const match of open) state[match.series!.id] = randomResult(match.series!, rng);
  }
  const matches = resolveBracket(region, format, seeds, state);
  const placings = getLeaguePlacings(format.bracket, matches, seeds);
  if (!placings) {
    fail(context, `${region} playoff did not finish`);
    return seeds;
  }
  // §4.1: 1 = câștigătoarea finalei, 2 = învinsa din finală, 3 = învinsa din Lower Final.
  const final = matches.find((match) => match.template.key === format.bracket.finalKey)!;
  const lowerFinal = matches.find((match) => match.template.key === "lb-final")!;
  check(placings[0] === final.winnerSlug && placings[1] === final.loserSlug, context, `${region} placings 1–2 do not match the final`);
  check(placings[2] === lowerFinal.loserSlug, context, `${region} placing 3 is not the Lower Final loser`);
  check(new Set(placings).size === seeds.length, context, `${region} placings have duplicates or missing teams`);
  return placings;
}

/** Joacă turneul cu rezultate aleatoare; verifică la fiecare pas că nicio echipă nu apare de două ori într-o rundă. */
function playTournament(initial: InternationalState, rng: () => number, context: string) {
  let state = initial;
  const seriesState: SeriesState = {};
  let view: InternationalView | null = null;
  for (let guard = 0; guard < 40; guard += 1) {
    const resolved = resolveInternational(state, seriesState);
    state = resolved.state;
    view = resolved.view;
    const byRound = new Map<number, string[]>();
    for (const series of view.series) byRound.set(series.round, [...(byRound.get(series.round) ?? []), series.leftTeamSlug, series.rightTeamSlug]);
    for (const [round, slugs] of byRound) check(new Set(slugs).size === slugs.length, context, `a team plays twice in round ${round}`);
    const playable = getPlayableSeries(view, seriesState);
    if (playable.length === 0) break;
    for (const series of playable) seriesState[series.id] = randomResult(series, rng);
  }
  check(view?.currentPhase === null, context, "tournament did not finish");
  // Reîncărcare: aceleași trageri la sorți, refăcute din rezultate pornind de la starea fără trageri.
  const replay = resolveInternational({ ...initial, draws: {} }, seriesState);
  check(JSON.stringify(replay.state.draws) === JSON.stringify(state.draws), context, "draws differ when rebuilt from the results");
  return { state, view: view!, seriesState };
}

const countBy = <T,>(items: T[], key: (item: T) => string) => {
  const counts: Record<string, number> = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return counts;
};

const stats = {
  swissRound1SameRegion: 0,
  swissLaterSameRegion: 0,
  swissRematches: 0,
  quarterfinalSameRegion: 0,
  quarterfinalRematches: 0,
  msiFirstRoundSameRegion: 0,
  msiExtraToRegion: {} as Record<string, number>,
  msiChampionAlreadyQualified: 0,
};

for (let index = 0; index < YEARS; index += 1) {
  const year = 2027 + index;
  const rng = createRng(`international-formats-test-${index}`);
  const yearContext = `year ${year}`;

  // ─── First Stand ───
  const winterPlacings = Object.fromEntries(INTERNATIONAL_REGIONS.map((region) => [region, leaguePlacings(region, rng, yearContext)])) as LeaguePlacings;
  const firstStand = playTournament(createFirstStand(year, winterPlacings), rng, `${yearContext} First Stand`);
  {
    const context = `${yearContext} First Stand`;
    const { state, view } = firstStand;
    check(state.teams.length === FIRST_STAND.teams, context, `${state.teams.length} teams`);
    check(new Set(state.teams.map((team) => team.slug)).size === FIRST_STAND.teams, context, "duplicate teams");
    const groupSeries = view.series.filter((series) => series.phase === "groups");
    const knockoutSeries = view.series.filter((series) => series.phase === "knockout");
    check(groupSeries.length === 10 && knockoutSeries.length === 3, context, `series per stage ${groupSeries.length}/${knockoutSeries.length}`);
    check(view.series.every((series) => series.bestOf === 5), context, "a series is not Bo5");
    for (const group of view.groupTables) check(group.rows.length === 4, context, `group ${group.name} has ${group.rows.length} teams`);
    // 2 / 2 calificate din grupe: semifinalele au exact locurile 1–2 din fiecare grupă, A1–B2 și B1–A2.
    const top = (name: string, place: number) => view.groupTables.find((group) => group.name === name)!.rows.find((row) => row.place === place)!.slug;
    const semis = knockoutSeries.filter((series) => series.matchKey.startsWith("sf"));
    const semiPairs = semis.map((series) => [series.leftTeamSlug, series.rightTeamSlug].join("|")).sort();
    check(JSON.stringify(semiPairs) === JSON.stringify([`${top("A", 1)}|${top("B", 2)}`, `${top("B", 1)}|${top("A", 2)}`].sort()), context, "semifinals are not A1–B2 / B1–A2");
    // Grupele: fiecare are câte o echipă din fiecare regiune; în anii impari LCK1 e în grupa A.
    for (const name of ["A", "B"]) check(new Set(state.groups[name].map((slug) => regionBySlug.get(slug))).size === 4, context, `group ${name} repeats a region`);
    const lck1 = winterPlacings.lck[0];
    check(state.groups[year % 2 === 1 ? "A" : "B"].includes(lck1), context, "LCK/LPL group swap is wrong for the year");
    check(view.placements.length === FIRST_STAND.teams, context, `${view.placements.length} placements`);
    check(new Set(view.regionRanking ?? []).size === 4, context, "region ranking incomplete");
    check(regionBySlug.get(view.championSlug!) === view.regionRanking![0], context, "champion's region is not ranked first");
  }

  // ─── MSI ───
  const springPlacings = Object.fromEntries(INTERNATIONAL_REGIONS.map((region) => [region, leaguePlacings(region, rng, yearContext)])) as LeaguePlacings;
  const msiInitial = createMsi(year, springPlacings, firstStand.view.regionRanking!);
  const msi = playTournament(msiInitial, rng, `${yearContext} MSI`);
  {
    const context = `${yearContext} MSI`;
    const { state, view } = msi;
    const regionCounts = countBy(state.teams, (team) => team.region);
    check(state.teams.length === MSI.teams, context, `${state.teams.length} teams`);
    check(INTERNATIONAL_REGIONS.every((region) => regionCounts[region] === MSI.slots[region]), context, `slots ${JSON.stringify(regionCounts)}`);
    const playIn = view.series.filter((series) => series.phase === "play-in");
    const bracket = view.series.filter((series) => series.phase === "bracket");
    check(playIn.length === 5 && bracket.length === 14, context, `series per stage ${playIn.length}/${bracket.length}`);
    check(view.series.every((series) => series.bestOf === 5), context, "a series is not Bo5");
    // Play-In: LCK3, LPL3 și locurile 2 ale ultimelor două regiuni de la First Stand; 2 calificate (seed 7 și 8).
    const playInTeams = state.groups["play-in"];
    const ranking = firstStand.view.regionRanking!;
    const expectedPlayIn = [springPlacings[ranking[2]][1], springPlacings[ranking[3]][1], springPlacings.lck[2], springPlacings.lpl[2]];
    check(JSON.stringify([...playInTeams].sort()) === JSON.stringify([...expectedPlayIn].sort()), context, "wrong Play-In teams");
    const bracketSeeds = state.draws["bracket-seeds"];
    const fromPlayIn = bracketSeeds.filter((slug) => playInTeams.includes(slug));
    check(fromPlayIn.length === 2, context, `${fromPlayIn.length} teams qualified from the Play-In`);
    check(bracketSeeds.slice(6).every((slug) => playInTeams.includes(slug)), context, "Play-In teams are not seeds 7–8");
    check(new Set(bracketSeeds).size === 8, context, "bracket seeds repeat a team");
    const firstRound = bracket.filter((series) => series.matchKey.startsWith("ub-r1"));
    stats.msiFirstRoundSameRegion += firstRound.filter((series) => regionBySlug.get(series.leftTeamSlug) === regionBySlug.get(series.rightTeamSlug)).length;
    check(view.placements.length === MSI.teams, context, `${view.placements.length} placements`);
    check(new Set(view.regionRanking ?? []).size === 4, context, "region ranking incomplete");
  }

  // ─── Worlds ───
  const summerPlacings = Object.fromEntries(INTERNATIONAL_REGIONS.map((region) => [region, leaguePlacings(region, rng, yearContext)])) as LeaguePlacings;
  const msiChampion = { slug: msi.view.championSlug!, region: regionBySlug.get(msi.view.championSlug!)! };
  const worlds = playTournament(createWorlds(year, summerPlacings, msiChampion, msi.view.regionRanking!), rng, `${yearContext} Worlds`);
  {
    const context = `${yearContext} Worlds`;
    const { state, view, seriesState } = worlds;
    const regionOf = (slug: string) => regionBySlug.get(slug);

    // 16 locuri: 4/4/3/3 + câștigătoarea MSI + locul în plus.
    check(state.teams.length === WORLDS.teams && new Set(state.teams.map((team) => team.slug)).size === WORLDS.teams, context, `${state.teams.length} teams`);
    const extraRegion = msi.view.regionRanking!.find((region) => region !== msiChampion.region)!;
    stats.msiExtraToRegion[extraRegion] = (stats.msiExtraToRegion[extraRegion] ?? 0) + 1;
    check(state.teams[0].slug === msiChampion.slug && state.teams[0].via === "msi-champion", context, "MSI champion missing");
    check(state.seeding[0] === msiChampion.slug, context, "MSI champion is not first in the Swiss order");
    const championWouldQualify = summerPlacings[msiChampion.region].slice(0, WORLDS.slots[msiChampion.region]).includes(msiChampion.slug);
    if (championWouldQualify) stats.msiChampionAlreadyQualified += 1;
    for (const region of INTERNATIONAL_REGIONS) {
      const quota = WORLDS.slots[region] + (region === extraRegion ? 1 : 0);
      const expected = summerPlacings[region].filter((slug) => slug !== msiChampion.slug).slice(0, quota);
      const actual = state.teams.filter((team) => team.region === region && team.via !== "msi-champion").map((team) => team.slug);
      check(JSON.stringify(actual) === JSON.stringify(expected), context, `${region} slots wrong (${actual.length} vs ${quota})`);
    }

    // Swiss.
    const swiss = view.series.filter((series) => series.phase === "swiss");
    const perRound = [1, 2, 3, 4, 5].map((round) => swiss.filter((series) => series.round === round).length);
    check(JSON.stringify(perRound) === JSON.stringify([8, 8, 8, 6, 3]), context, `Swiss series per round ${perRound.join("/")}`);
    const records = new Map(state.seeding.map((slug) => [slug, { wins: 0, losses: 0, opponents: [] as string[] }]));
    for (let round = 1; round <= SWISS_FORMAT.rounds; round += 1) {
      for (const series of swiss.filter((entry) => entry.round === round)) {
        const left = records.get(series.leftTeamSlug)!;
        const right = records.get(series.rightTeamSlug)!;
        check(left.wins === right.wins && left.losses === right.losses, context, `Swiss round ${round} pairs different records`);
        check(left.wins < 3 && left.losses < 3 && right.wins < 3 && right.losses < 3, context, `a finished team plays in round ${round}`);
        check(series.bestOf === swissBestOf(left, right), context, `round ${round} ${left.wins}-${left.losses} is Bo${series.bestOf}`);
        check(series.bestOf === (left.wins === 2 || left.losses === 2 ? 3 : 1), context, `round ${round} Bo${series.bestOf} at ${left.wins}-${left.losses}`);
        const sameRegion = regionOf(series.leftTeamSlug) === regionOf(series.rightTeamSlug);
        if (round === 1) {
          stats.swissRound1SameRegion += sameRegion ? 1 : 0;
          check(state.seeding.indexOf(series.leftTeamSlug) < 8 && state.seeding.indexOf(series.rightTeamSlug) >= 8, context, "round 1 is not top pool vs bottom pool");
        } else {
          stats.swissLaterSameRegion += sameRegion ? 1 : 0;
        }
        if (left.opponents.includes(series.rightTeamSlug)) stats.swissRematches += 1;
        left.opponents.push(series.rightTeamSlug);
        right.opponents.push(series.leftTeamSlug);
        const result = seriesState[series.id];
        const leftWon = result.winnerTeamSlug === series.leftTeamSlug;
        (leftWon ? left : right).wins += 1;
        (leftWon ? right : left).losses += 1;
      }
    }
    const table = view.swissTable!;
    const advanced = table.filter((row) => row.status === "advanced");
    const eliminated = table.filter((row) => row.status === "eliminated");
    check(advanced.length === 8 && eliminated.length === 8, context, `Swiss ${advanced.length} advance / ${eliminated.length} out`);
    const distribution = [0, 1, 2].map((losses) => advanced.filter((row) => row.losses === losses).length);
    check(JSON.stringify(distribution) === JSON.stringify([2, 3, 3]), context, `Swiss distribution ${distribution.join("/")}`);

    // Knockout.
    const knockout = view.series.filter((series) => series.phase === "knockout");
    check(knockout.length === 7 && knockout.every((series) => series.bestOf === 5), context, "knockout is not 7 Bo5 series");
    const quarterfinals = knockout.filter((series) => series.matchKey.startsWith("qf"));
    const lossesOf = (slug: string) => table.find((row) => row.slug === slug)!.losses;
    const unbeatenQfs = quarterfinals.filter((series) => lossesOf(series.leftTeamSlug) === 0 || lossesOf(series.rightTeamSlug) === 0);
    check(unbeatenQfs.length === 2, context, "the two 3-0 teams meet in a quarterfinal");
    check(unbeatenQfs.every((series) => lossesOf(series.leftTeamSlug) + lossesOf(series.rightTeamSlug) === 2), context, "a 3-0 team does not face a 3-2 team");
    const half = (key: string) => (key === "qf1" || key === "qf2" ? "top" : "bottom");
    check(new Set(unbeatenQfs.map((series) => half(series.matchKey))).size === 2, context, "both 3-0 teams are in the same half");
    for (const series of quarterfinals) {
      if (regionOf(series.leftTeamSlug) === regionOf(series.rightTeamSlug)) stats.quarterfinalSameRegion += 1;
      if (records.get(series.leftTeamSlug)!.opponents.includes(series.rightTeamSlug)) stats.quarterfinalRematches += 1;
    }
    // Dialogul de calificare (§5.1) folosește regionQualifiers: aceleași echipe ca turneul.
    for (const region of INTERNATIONAL_REGIONS) {
      const fromDialog = regionQualifiers("worlds", region, summerPlacings[region], { champion: msiChampion, regionRanking: msi.view.regionRanking! });
      const inTournament = state.teams.filter((team) => team.region === region);
      check(JSON.stringify(fromDialog) === JSON.stringify(inTournament), context, `${region} qualification dialog differs from the tournament`);
    }
    check(view.placements.length === WORLDS.teams, context, `${view.placements.length} placements`);
    check(view.championSlug !== null && view.runnerUpSlug !== null, context, "no champion");
  }
}

const per = (value: number, total: number) => `${value} (${((value / total) * 100).toFixed(2)}% of matches)`;
console.log(`International formats: ${YEARS} × First Stand, MSI, Worlds (random results).`);
console.log(`  Swiss round 1, same-region matches: ${per(stats.swissRound1SameRegion, YEARS * 8)} — target 0`);
console.log(`  Swiss rounds 2–5, same-region matches: ${per(stats.swissLaterSameRegion, YEARS * 25)}`);
console.log(`  Swiss rematches: ${per(stats.swissRematches, YEARS * 25)}`);
console.log(`  Quarterfinals, same-region matches: ${per(stats.quarterfinalSameRegion, YEARS * 4)}`);
console.log(`  Quarterfinals, rematches from Swiss: ${per(stats.quarterfinalRematches, YEARS * 4)}`);
console.log(`  MSI first bracket round, same-region matches: ${per(stats.msiFirstRoundSameRegion, YEARS * 4)}`);
console.log(`  MSI extra Worlds slot by region: ${JSON.stringify(stats.msiExtraToRegion)}`);
console.log(`  MSI champion already in its league's Worlds slots: ${stats.msiChampionAlreadyQualified} / ${YEARS}`);

if (stats.swissRound1SameRegion > 0) fail("Swiss round 1", `${stats.swissRound1SameRegion} same-region matches (target 0)`);
if (failures.length > 0) {
  console.error(`\n${failures.length} failure(s):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log("All international format checks passed.");
