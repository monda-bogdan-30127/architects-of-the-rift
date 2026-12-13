// QUALIFICATION_RACE §4.4 — testul statusurilor de pe pagina „Road to”. 300 de situații aleatoare (ligi diferite,
// momente diferite din sezonul regulat și din playoff, reguli de calificare First Stand / MSI / Worlds); fiecare se
// completează de 1.000 de ori cu rezultate aleatoare. Un status „sigur” nu are voie să fie contrazis niciodată:
// - „Playoffs clinched” → în playoff în toate completările; „Eliminated” → în niciuna;
// - „Qualified” → calificată în toate; „Out” → în niciuna;
// - „Win and in” → calificată în toate completările în care câștigă următoarea serie;
// - „One loss from out” → necalificată în toate completările în care o pierde.
//   npx tsx scripts/qualification-race.ts [--situations 300] [--completions 1000]

import { getLeagueFormat, type LeagueFormat } from "@/app/data/leagueFormats";
import { INTERNATIONAL_REGIONS, type InternationalId, type InternationalRegion } from "@/app/data/internationalFormats";
import { buildRoundRobinSchedule, buildStandings, getRegionTeams, resolveBracket, type SeriesDefinition, type SeriesState } from "@/app/utils/leagueBracket";
import { createRng, getLeaguePlacings, regionQualifiers, type MsiOutcome } from "@/app/utils/internationalBracket";
import { playoffOutlook, regularSeasonRace, type QualifyRule } from "@/app/utils/qualificationRace";

const arg = (name: string, fallback: number) => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? Number(process.argv[index + 1]) : fallback;
};
const SITUATIONS = arg("situations", 300);
const COMPLETIONS = arg("completions", 1000);
const rng = createRng("qualification-race-test");
const pick = <T,>(items: T[]): T => items[Math.floor(rng() * items.length)];

function randomResult(series: SeriesDefinition, bestOf: number) {
  const need = Math.ceil(bestOf / 2);
  const leftWon = rng() < 0.5;
  const loserWins = Math.floor(rng() * need);
  return {
    winnerTeamSlug: leftWon ? series.leftTeamSlug : series.rightTeamSlug,
    leftWins: leftWon ? need : loserWins,
    rightWins: leftWon ? loserWins : need,
    completedAt: 0,
    resolution: "simulated" as const,
  };
}

/** Completează aleator tot ce lipsește (sezonul regulat, apoi playoff-ul); întoarce starea finală. */
function complete(region: string, format: LeagueFormat, schedule: SeriesDefinition[], from: SeriesState, maxPlayoffRound = Infinity): SeriesState {
  const state: SeriesState = { ...from };
  for (const series of schedule) if (!state[series.id]) state[series.id] = randomResult(series, 3);
  const order = buildStandings(region, schedule, state, "current").map((row) => row.team.slug);
  for (;;) {
    const playable = resolveBracket(region, format, order.slice(0, format.bracket.teams), state).filter(
      (match) => match.series && !match.result && match.template.round <= maxPlayoffRound,
    );
    if (playable.length === 0) return state;
    for (const match of playable) state[match.series!.id] = randomResult(match.series!, 5);
  }
}

function finalQualified(region: string, format: LeagueFormat, schedule: SeriesDefinition[], state: SeriesState, qualify: QualifyRule) {
  const order = buildStandings(region, schedule, state, "current").map((row) => row.team.slug);
  const matches = resolveBracket(region, format, order.slice(0, format.bracket.teams), state);
  // Fără playoff jucat (verificarea sezonului regulat): doar echipele din playoff.
  const placings = getLeaguePlacings(format.bracket, matches, order);
  return { playoffTeams: new Set(order.slice(0, format.bracket.teams)), qualified: new Set(placings ? qualify(placings).map((team) => team.slug) : []), matches };
}

function randomRule(region: InternationalRegion): { label: string; qualify: QualifyRule } {
  const id = pick<InternationalId>(["first-stand", "msi", "worlds"]);
  if (id !== "worlds") return { label: id, qualify: (placings) => regionQualifiers(id, region, placings) };
  // Worlds: câștigătoarea MSI (uneori din liga asta, exclusă din locurile ei) și regiunea cu locul în plus.
  const fromHere = rng() < 0.5;
  const championRegion = fromHere ? region : pick(INTERNATIONAL_REGIONS.filter((entry) => entry !== region));
  const champion = pick(getRegionTeams(championRegion)).slug;
  const ranking = [...INTERNATIONAL_REGIONS].sort(() => rng() - 0.5);
  const msi: MsiOutcome = { champion: { slug: champion, region: championRegion }, regionRanking: ranking };
  const extra = ranking.find((entry) => entry !== championRegion);
  return { label: `worlds (MSI champion ${fromHere ? "from this league" : "elsewhere"}${extra === region ? ", +1 slot" : ""})`, qualify: (placings) => regionQualifiers("worlds", region, placings, msi) };
}

const counts: Record<string, number> = {};
const count = (key: string) => (counts[key] = (counts[key] ?? 0) + 1);
const failures: string[] = [];
const started = performance.now();

for (let situation = 0; situation < SITUATIONS; situation += 1) {
  const region = pick(INTERNATIONAL_REGIONS);
  const format = getLeagueFormat(region);
  const schedule = buildRoundRobinSchedule(region, 1);
  const rule = randomRule(region);
  const where = `situation ${situation} (${region}, ${rule.label})`;

  if (rng() < 0.5) {
    // Sezonul regulat: primele m serii (în ordinea programului), m aleator.
    const played = Math.floor(rng() * (schedule.length + 1));
    const state: SeriesState = {};
    for (const series of schedule.slice(0, played)) state[series.id] = randomResult(series, 3);
    const rows = regularSeasonRace(region, schedule, state, format);
    rows.forEach((row) => count(`regular:${row.status}`));
    const violations = new Map<string, number>();
    for (let run = 0; run < COMPLETIONS; run += 1) {
      const { playoffTeams } = finalQualified(region, format, schedule, complete(region, format, schedule, state, 0), rule.qualify);
      for (const row of rows) {
        if (row.status === "clinched" && !playoffTeams.has(row.slug)) violations.set(`${row.slug} clinched but missed playoffs`, (violations.get(`${row.slug} clinched but missed playoffs`) ?? 0) + 1);
        if (row.status === "eliminated" && playoffTeams.has(row.slug)) violations.set(`${row.slug} eliminated but made playoffs`, (violations.get(`${row.slug} eliminated but made playoffs`) ?? 0) + 1);
      }
    }
    for (const [text, times] of violations) failures.push(`${where}, ${played}/${schedule.length} series: ${text} (${times}/${COMPLETIONS})`);
    continue;
  }

  // Playoff-ul: sezonul regulat întreg, rundele de playoff până la r (r aleator, uneori și o parte din runda r + 1).
  const regular: SeriesState = {};
  for (const series of schedule) regular[series.id] = randomResult(series, 3);
  const rounds = Math.max(...format.bracket.matches.map((match) => match.round));
  const upTo = Math.floor(rng() * rounds);
  let state = complete(region, format, schedule, regular, upTo);
  if (rng() < 0.5) {
    const order = buildStandings(region, schedule, state, "current").map((row) => row.team.slug);
    for (const match of resolveBracket(region, format, order.slice(0, format.bracket.teams), state)) {
      if (match.series && !match.result && rng() < 0.5) state = { ...state, [match.series.id]: randomResult(match.series, 5) };
    }
  }
  const order = buildStandings(region, schedule, state, "current").map((row) => row.team.slug);
  const outlook = playoffOutlook(region, format, order, state, rule.qualify);
  outlook.forEach((entry) => {
    count(`playoff:${entry.status}`);
    if (entry.winAndIn) count("playoff:win-and-in");
    if (entry.oneLossFromOut) count("playoff:one-loss-from-out");
    if (entry.winAndIn && entry.oneLossFromOut) count("playoff:both");
  });
  const violations = new Map<string, number>();
  const flag = (text: string) => violations.set(text, (violations.get(text) ?? 0) + 1);
  for (let run = 0; run < COMPLETIONS; run += 1) {
    const { qualified, matches } = finalQualified(region, format, schedule, complete(region, format, schedule, state), rule.qualify);
    for (const entry of outlook) {
      const isIn = qualified.has(entry.slug);
      if (entry.status === "qualified" && !isIn) flag(`${entry.slug} qualified but missed`);
      if (entry.status === "out" && isIn) flag(`${entry.slug} out but qualified`);
      if (!entry.nextMatchKey || (!entry.winAndIn && !entry.oneLossFromOut)) continue;
      const won = matches.find((match) => match.template.key === entry.nextMatchKey)?.winnerSlug === entry.slug;
      if (entry.winAndIn && won && !isIn) flag(`${entry.slug} win-and-in (${entry.nextMatchLabel}) won but missed`);
      if (entry.oneLossFromOut && !won && isIn) flag(`${entry.slug} one-loss-from-out (${entry.nextMatchLabel}) lost but qualified`);
    }
  }
  for (const [text, times] of violations) failures.push(`${where}, playoff after round ${upTo}: ${text} (${times}/${COMPLETIONS})`);
}

// Timpul de calcul la începutul playoff-ului double-8 (LPL, 14 meciuri nejucate: 2^14 combinații).
const lpl = getLeagueFormat("lpl");
const lplSchedule = buildRoundRobinSchedule("lpl", 1);
const lplState: SeriesState = {};
for (const series of lplSchedule) lplState[series.id] = randomResult(series, 3);
const lplOrder = buildStandings("lpl", lplSchedule, lplState, "current").map((row) => row.team.slug);
const timings: number[] = [];
for (let run = 0; run < 5; run += 1) {
  const t0 = performance.now();
  playoffOutlook("lpl", lpl, lplOrder, lplState, (placings) => regionQualifiers("msi", "lpl", placings));
  timings.push(performance.now() - t0);
}

console.log(`Qualification race: ${SITUATIONS} situations × ${COMPLETIONS} random completions (${((performance.now() - started) / 1000).toFixed(1)} s).`);
console.log("  Statuses seen:", JSON.stringify(counts));
console.log(`  playoffOutlook at the start of a double-8 playoff: ${timings.map((ms) => ms.toFixed(0)).join(", ")} ms`);
const required = ["regular:clinched", "regular:eliminated", "regular:race", "playoff:qualified", "playoff:out", "playoff:race", "playoff:win-and-in", "playoff:one-loss-from-out"];
const missing = required.filter((key) => !counts[key]);
if (missing.length) failures.push(`statuses never produced (the test would not catch a wrong rule): ${missing.join(", ")}`);
if (failures.length) {
  console.error(`FAILED (${failures.length}):\n  ${failures.slice(0, 20).join("\n  ")}`);
  process.exit(1);
}
console.log("All qualification race checks passed.");
