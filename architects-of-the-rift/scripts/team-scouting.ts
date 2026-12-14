// ROSTERS_SCOUTING §2 — testul cartonașului de scouting (app/utils/teamScouting.ts), rulat de `npm run check`. Un jurnal
// aleator (ligă + turneu, sezon regulat + playoff, split-ul curent și unul trecut) și o arhivă; pentru fiecare echipă și
// mai multe selecții, totalurile din cartonaș = suma rândurilor din jurnal (și a tuplurilor din arhivă) ale echipei:
// - jocurile (5 rânduri pe joc), victoriile, părțile albastră / roșie;
// - campionii pe rol (suma jocurilor = rândurile + jocurile din arhivă);
// - seriile terminate și ultimele 5 (cea mai recentă prima); seria fără rezultat nu intră.
// Plus timpul de calcul pe un jurnal de mărimea unui split întreg (ținta: sub 50 ms).
//   npx tsx scripts/team-scouting.ts

import { performance } from "perf_hooks";
import type { Role } from "@/app/types/champion";
import type { AwardRecord } from "@/app/draft-engine/awardsStorage";
import { competitionKey, splitKey, type GameLogRow, type SplitArchive, type StatSelection, type StatSources, type StatTuple } from "@/app/draft-engine/gameLogStorage";
import type { SeriesState } from "@/app/utils/leagueBracket";
import { createRng } from "@/app/utils/internationalBracket";
import { computeTeamScouting } from "@/app/utils/teamScouting";

const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const failures: string[] = [];
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
};

/** Jurnalul: `seriesCount` serii între `teamCount` echipe, Bo3 / Bo5, cu 10 rânduri pe joc. */
function buildLog(seed: string, teamCount: number, seriesCount: number) {
  const rng = createRng(seed);
  const pick = <T,>(items: T[]) => items[Math.floor(rng() * items.length)];
  const teamSlugs = Array.from({ length: teamCount }, (_, index) => `team-${index}`);
  const championPool = Array.from({ length: 40 }, (_, index) => `champ-${index}`);
  const rows: GameLogRow[] = [];
  const state: SeriesState = {};
  for (let index = 0; index < seriesCount; index += 1) {
    const left = pick(teamSlugs);
    const right = pick(teamSlugs.filter((slug) => slug !== left));
    const international = rng() < 0.2;
    const stage = rng() < 0.3 ? "playoff" : "regular";
    const split = rng() < 0.85 ? "spring" : "winter";
    const seriesId = `${international ? "msi-2027" : "lck"}-${stage}-${index}-${left}-${right}`;
    const need = stage === "playoff" ? 3 : 2;
    let leftWins = 0;
    let rightWins = 0;
    // Ultima serie a jurnalului e „în curs”: un joc, fără rezultat.
    const unfinished = index === seriesCount - 1;
    for (let game = 1; leftWins < need && rightWins < need; game += 1) {
      const leftWon = rng() < 0.5;
      if (leftWon) leftWins += 1;
      else rightWins += 1;
      const leftSide = rng() < 0.5 ? "blue" : "red";
      for (const [team, opponent, won, side] of [
        [left, right, leftWon, leftSide],
        [right, left, !leftWon, leftSide === "blue" ? "red" : "blue"],
      ] as const) {
        for (const role of ROLES) {
          rows.push({
            playerId: `${team}-${role}`,
            teamSlug: team,
            role,
            championId: pick(championPool),
            opponentTeamSlug: opponent,
            side,
            kills: 1,
            deaths: 1,
            assists: 1,
            score: 7,
            result: won ? "win" : "loss",
            isGameMvp: false,
            competition: international ? { type: "international", id: "msi" } : { type: "league", id: "lck" },
            stage,
            seriesId,
            gameNumber: game,
            year: 2027,
            split,
          });
        }
      }
      if (unfinished) break;
    }
    if (!unfinished) {
      state[seriesId] = { winnerTeamSlug: leftWins > rightWins ? left : right, leftWins, rightWins, completedAt: 0, resolution: "simulated" } as SeriesState[string];
    }
  }
  return { rows, state, teamSlugs, championPool, rng };
}

/** Arhiva Winter 2026: fiecare jucător cu câțiva campioni (plus un „*” de la „Before 20XX”). */
function buildArchive(teamSlugs: string[], championPool: string[], rng: () => number): SplitArchive {
  const players: SplitArchive[string]["competitions"][string]["players"] = {};
  for (const team of teamSlugs) {
    for (const role of ROLES) {
      const byChampion: Record<string, StatTuple> = {};
      for (let index = 0; index < 6; index += 1) {
        const games = 1 + Math.floor(rng() * 6);
        byChampion[championPool[Math.floor(rng() * championPool.length)]] = [games, Math.floor(rng() * (games + 1)), 0, 0, 0, 0, 0];
      }
      players[`${team}-${role}`] = { teamSlug: team, role, stages: { regular: byChampion } };
    }
  }
  return { "2026-winter": { year: 2026, split: "winter", competitions: { "league:lck": { competition: { type: "league", id: "lck" }, players } } } };
}

const { rows, state, teamSlugs, championPool, rng } = buildLog("team-scouting-test", 8, 120);
const archive = buildArchive(teamSlugs, championPool, rng);
const sources: StatSources = { log: rows, archive, legacy: null, currentSplitKey: splitKey(2027, "spring") };
const awards: AwardRecord[] = [
  ...ROLES.map((role) => ({ playerId: `team-0-${role}`, award: "champion" as const, league: { type: "league" as const, id: "lck" }, year: 2026, split: "summer", team: "team-0" })),
  { playerId: "team-0-mid", award: "champion", league: { type: "international", id: "worlds" }, year: 2026, split: null, team: "team-0" },
  { playerId: "team-0-mid", award: "season_mvp", league: { type: "league", id: "lck" }, year: 2026, split: "summer", team: "team-0" },
];

const selections: StatSelection[] = [
  { split: "current", competition: "all", stage: "all" },
  { split: "current", competition: "all", stage: "regular" },
  { split: "current", competition: "league:lck", stage: "playoff" },
  { split: "current", competition: "international:msi", stage: "all" },
  { split: "2027-winter", competition: "all", stage: "all" },
  { split: "2026-winter", competition: "all", stage: "all" },
  { split: "career", competition: "all", stage: "all" },
  { split: "legacy", competition: "all", stage: "all" },
];

for (const team of teamSlugs) {
  for (const selection of selections) {
    const name = `${team} ${selection.split}/${selection.competition}/${selection.stage}`;
    const scouting = computeTeamScouting(sources, team, selection, state, awards);
    const splitOk = (key: string) => selection.split === "career" || key === (selection.split === "current" ? sources.currentSplitKey : selection.split);
    const matching =
      selection.split === "legacy"
        ? []
        : rows.filter(
            (row) =>
              row.teamSlug === team &&
              splitOk(splitKey(row.year, row.split)) &&
              (selection.competition === "all" || competitionKey(row.competition) === selection.competition) &&
              (selection.stage === "all" || row.stage === selection.stage),
          );
    const archived =
      selection.split !== "legacy" && splitOk("2026-winter") && (selection.competition === "all" || selection.competition === "league:lck") && selection.stage !== "playoff"
        ? ROLES.map((role) => Object.values(archive["2026-winter"].competitions["league:lck"].players[`${team}-${role}`].stages.regular!))
        : null;
    const archivedGames = archived ? archived.map((tuples) => tuples.reduce((sum, tuple) => sum + tuple[0], 0)) : [];
    const archivedTeamGames = archivedGames.length ? Math.max(...archivedGames) : 0;

    const logGames = matching.length / 5;
    const logWins = matching.filter((row) => row.result === "win").length / 5;
    check(`${name}: whole games`, Number.isInteger(logGames));
    const totalGames = scouting.games.wins + scouting.games.losses;
    check(`${name}: games`, totalGames === logGames + archivedTeamGames, `${totalGames} vs ${logGames} + ${archivedTeamGames}`);
    const championGames = ROLES.reduce((sum, role) => sum + scouting.championsByRole[role].reduce((acc, entry) => acc + entry.games, 0), 0);
    const archivedRows = archivedGames.reduce((sum, games) => sum + games, 0);
    check(`${name}: champion games = rows`, championGames === matching.length + archivedRows, `${championGames} vs ${matching.length} + ${archivedRows}`);
    for (const role of ROLES) {
      const roleRows = matching.filter((row) => row.role === role);
      const roleWins = scouting.championsByRole[role].reduce((acc, entry) => acc + entry.wins, 0);
      const archivedWins = archived ? archived[ROLES.indexOf(role)].reduce((sum, tuple) => sum + tuple[1], 0) : 0;
      check(`${name}: ${role} wins`, roleWins === roleRows.filter((row) => row.result === "win").length + archivedWins);
    }
    if (matching.length) {
      check(`${name}: sides`, scouting.sides !== null && scouting.sides.blue.wins + scouting.sides.blue.losses + scouting.sides.red.wins + scouting.sides.red.losses === logGames);
      check(`${name}: side wins`, scouting.sides !== null && scouting.sides.blue.wins + scouting.sides.red.wins === logWins);
      const seriesIds = [...new Set(matching.map((row) => row.seriesId))].filter((id) => state[id]);
      const wins = seriesIds.filter((id) => state[id].winnerTeamSlug === team).length;
      check(`${name}: series`, scouting.series !== null && scouting.series.wins === wins && scouting.series.losses === seriesIds.length - wins);
      const expectedLast = seriesIds.slice(-5).reverse();
      check(`${name}: last 5`, JSON.stringify(scouting.lastSeries.map((entry) => entry.seriesId)) === JSON.stringify(expectedLast));
    } else {
      check(`${name}: no series without log rows`, scouting.series === null && scouting.sides === null && scouting.lastSeries.length === 0);
    }
    check(`${name}: archive flag`, scouting.fromArchive === archivedTeamGames > 0);
  }
}

const titles = computeTeamScouting(sources, "team-0", selections[0], state, awards).titles;
check("titles", JSON.stringify(titles.map((title) => title.label)) === JSON.stringify(["Worlds 2026", "LCK Summer 2026"]), JSON.stringify(titles));
check("no titles", computeTeamScouting(sources, "team-1", selections[0], state, awards).titles.length === 0);

// Timpul: un jurnal cât un split întreg al tuturor ligilor (~1.000 de serii, ~25.000 de rânduri) și arhiva.
const big = buildLog("team-scouting-time", 40, 1000);
const bigSources: StatSources = { log: big.rows, archive: buildArchive(big.teamSlugs, big.championPool, big.rng), legacy: null, currentSplitKey: splitKey(2027, "spring") };
const runs = 20;
const started = performance.now();
for (let index = 0; index < runs; index += 1) computeTeamScouting(bigSources, `team-${index % 40}`, { split: "career", competition: "all", stage: "all" }, big.state, awards);
const perTeam = (performance.now() - started) / runs;
console.log(`team-scouting: ${big.rows.length} log rows → ${perTeam.toFixed(1)} ms per team (target < 50 ms)`);
check("time", perTeam < 50, `${perTeam.toFixed(1)} ms`);

if (failures.length) {
  console.error(`team-scouting: ${failures.length} failure(s)\n  ${failures.slice(0, 20).join("\n  ")}`);
  process.exit(1);
}
console.log("team-scouting: ok");
