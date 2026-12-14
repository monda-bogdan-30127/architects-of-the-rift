// ROSTERS_SCOUTING §3 — testul vederii sincronizate (app/utils/syncedView.ts), rulat de `npm run check`. Userul în LCK,
// după runda 3; celelalte ligi jucate întregi de worker. Verifică:
// - liga străină se vede doar până la runda sincronizată (regula din Road to), iar seriile de după ea lipsesc din stare;
// - rândurile din jurnal ale ligii străine din split-ul curent rămân doar din seriile vizibile; cele din alt split, din
//   liga userului și din turnee rămân toate;
// - premiile ligii străine din split-ul curent: Season MVP după sezonul regulat al userului, titlul după finala lui.
//   npx tsx scripts/synced-view.ts

import { getLeagueFormat } from "@/app/data/leagueFormats";
import { INTERNATIONAL_REGIONS } from "@/app/data/internationalFormats";
import { buildRoundRobinSchedule, buildStandings, resolveBracket, type SeriesDefinition, type SeriesState } from "@/app/utils/leagueBracket";
import { buildSyncedView, syncedAwards, syncedGameLog } from "@/app/utils/syncedView";
import type { GameLogRow } from "@/app/draft-engine/gameLogCodec";
import type { AwardRecord } from "@/app/draft-engine/awardsStorage";

const failures: string[] = [];
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
};

const result = (series: SeriesDefinition, leftWon: boolean) => ({
  winnerTeamSlug: leftWon ? series.leftTeamSlug : series.rightTeamSlug,
  leftWins: leftWon ? 2 : 1,
  rightWins: leftWon ? 1 : 2,
  completedAt: 0,
  resolution: "simulated" as const,
});

/** Liga întreagă (sezon regulat + playoff), cu rezultate deterministe. */
function playLeague(region: string, state: SeriesState) {
  const format = getLeagueFormat(region);
  const schedule = buildRoundRobinSchedule(region, format.regularSeason.legs);
  schedule.forEach((series, index) => (state[series.id] = result(series, index % 3 !== 0)));
  const seeds = buildStandings(region, schedule, state, "current").slice(0, format.bracket.teams).map((row) => row.team.slug);
  for (;;) {
    const playable = resolveBracket(region, format, seeds, state).filter((match) => match.series && !match.result);
    if (playable.length === 0) break;
    for (const match of playable) state[match.series!.id] = result(match.series!, true);
  }
  return { format, schedule };
}

const USER = "lck";
const USER_ROUNDS = 3;
const state: SeriesState = {};
const userFormat = getLeagueFormat(USER);
const userSchedule = buildRoundRobinSchedule(USER, userFormat.regularSeason.legs);
userSchedule.filter((series) => series.round <= USER_ROUNDS).forEach((series) => (state[series.id] = result(series, true)));
const others = Object.fromEntries(INTERNATIONAL_REGIONS.filter((region) => region !== USER).map((region) => [region, playLeague(region, state)]));

const view = buildSyncedView(state, USER, 2027, "winter", "current");
const fraction = userSchedule.filter((series) => state[series.id]).length / userSchedule.length;

for (const [region, { schedule }] of Object.entries(others)) {
  const league = view.leagues[region as keyof typeof view.leagues];
  const expectedRounds = Math.floor(fraction * Math.max(...schedule.map((series) => series.round)));
  const visible = schedule.filter((series) => league.seriesState[series.id]);
  check(`${region}: progress`, league.progress.stage === "regular" && (league.progress as { rounds: number }).rounds === expectedRounds, JSON.stringify(league.progress));
  check(`${region}: visible rounds`, visible.every((series) => series.round <= expectedRounds) && visible.length === schedule.filter((series) => series.round <= expectedRounds).length);
  check(`${region}: no playoff series`, !Object.keys(league.seriesState).some((id) => id.includes("-playoff-")));
  check(`${region}: global state cut too`, Object.keys(view.seriesState).filter((id) => id.startsWith(`${region}-`)).length === visible.length);
}
check("user league whole", userSchedule.filter((series) => view.seriesState[series.id]).length === userSchedule.filter((series) => state[series.id]).length);

// Rândurile: o linie pe serie jucată (orice ligă), plus una din split-ul trecut și una de turneu pentru LPL.
const row = (seriesId: string, region: string, split: GameLogRow["split"] = "winter", type: "league" | "international" = "league"): GameLogRow => ({
  playerId: "p",
  teamSlug: "t",
  role: "top",
  championId: "c",
  opponentTeamSlug: "o",
  side: "blue",
  kills: 0,
  deaths: 0,
  assists: 0,
  score: 7,
  result: "win",
  isGameMvp: false,
  competition: { type, id: type === "league" ? region : "msi" },
  stage: "regular",
  seriesId,
  gameNumber: 1,
  year: 2027,
  split,
});
const rows = Object.keys(state).map((id) => row(id, id.split("-")[0]));
const lplSeries = Object.keys(state).filter((id) => id.startsWith("lpl-"));
rows.push(row(lplSeries[lplSeries.length - 1], "lpl", "summer"), row("msi-2027-x", "lpl", "winter", "international"));
const kept = syncedGameLog(rows, view);
const expectedKept = rows.filter(
  (entry) => entry.competition.type !== "league" || entry.split !== "winter" || entry.competition.id === USER || Boolean(view.seriesState[entry.seriesId]),
);
check("game log rows", kept.length === expectedKept.length && kept.length < rows.length, `${kept.length} kept of ${rows.length}, expected ${expectedKept.length}`);
check("other split and tournament rows kept", kept.some((entry) => entry.split === "summer") && kept.some((entry) => entry.competition.type === "international"));

// Premiile.
const award = (kind: AwardRecord["award"], region: string, split: AwardRecord["split"] = "winter"): AwardRecord =>
  ({ playerId: "p", award: kind, league: { type: "league", id: region }, year: 2027, split, team: "t" }) as AwardRecord;
const awards = [award("season_mvp", "lpl"), award("champion", "lpl"), award("season_mvp", "lck"), award("champion", "lpl", "spring")];
const midSeason = syncedAwards(awards, view);
check("awards mid-season", midSeason.length === 2 && !midSeason.some((entry) => entry.league.id === "lpl" && entry.split === "winter"));

// Userul după sezonul regulat (fără playoff): Season MVP-ul LPL apare, titlul nu.
userSchedule.forEach((series) => (state[series.id] = result(series, true)));
const afterRegular = syncedAwards(awards, buildSyncedView(state, USER, 2027, "winter", "current"));
check("awards after regular season", afterRegular.some((entry) => entry.award === "season_mvp" && entry.league.id === "lpl") && !afterRegular.some((entry) => entry.award === "champion" && entry.split === "winter"));

// Userul după finală: tot.
playLeague(USER, state);
const done = buildSyncedView(state, USER, 2027, "winter", "current");
check("awards after final", syncedAwards(awards, done).length === awards.length);
check("all visible after final", Object.keys(done.seriesState).length === Object.keys(state).length && syncedGameLog(rows, done).length === rows.length);

if (failures.length) {
  console.error(`synced-view: ${failures.length} failure(s)\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log("synced-view: ok");
