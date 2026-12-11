// PLAYTEST_1_FIXES §7 — programul, clasamentul și bracket-ul de playoff, derivate din formatul ligii
// (app/data/leagueFormats.ts) și din `rift-series-state`. Fără React și fără localStorage (testabil în scripturi).

import { teams } from "@/app/data/teams";
import type { Team } from "@/app/types/team";
import type { BracketMatchTemplate, BracketSource, BracketTemplate, LeagueFormat, SplitFormatMode } from "@/app/data/leagueFormats";
import type { SeriesBestOf } from "@/app/draft-engine/draftTypes";
import type { Competition, GameStage } from "@/app/draft-engine/gameLogStorage";
import type { SeriesMeta } from "@/app/draft-engine/seriesMeta";

export type SeriesDefinition = {
  id: string;
  region: string;
  bestOf: SeriesBestOf;
  /** INTERNATIONALS §2: liga (sau turneul) și stage-ul seriei, explicite. */
  competition: Competition;
  stage: GameStage;
  stageLabel: string;
  leftTeamSlug: string;
  rightTeamSlug: string;
  round: number;
  leg: number;
};

export type SeriesResult = {
  winnerTeamSlug: string;
  leftWins: number;
  rightWins: number;
  completedAt: number;
  resolution: "played" | "simulated";
};

export type SeriesState = Record<string, SeriesResult>;

export type StandingRow = {
  team: Team;
  wins: number;
  losses: number;
  gameWins: number;
  gameLosses: number;
};

/** INTERNATIONALS §2: ce primește seria activă (createInitialSeries) din definiția ei. */
export function getSeriesMeta(series: SeriesDefinition): SeriesMeta {
  return { bestOf: series.bestOf, competition: series.competition, stage: series.stage };
}

const leagueCompetition = (region: string): Competition => ({ type: "league", id: region.toLowerCase() });

export function isPlayoffSeriesId(seriesId: string) {
  return seriesId.toLowerCase().includes("playoff");
}

/** Echipele din id-ul seriei: ultimele două segmente (slug-urile nu conțin „-”). */
export function getTeamSlugsFromSeriesId(seriesId: string) {
  const parts = seriesId.split("-");
  return { leftTeamSlug: parts[parts.length - 2] ?? "", rightTeamSlug: parts[parts.length - 1] ?? "" };
}

export function getRegionTeams(region: string): Team[] {
  return teams.filter((team) => team.region.toLowerCase() === region.toLowerCase()).sort((a, b) => a.sortOrder - b.sortOrder);
}

// ─── Sezonul regulat ──────────────────────────────────────────────────────────
/**
 * Round robin prin rotație (metoda cercului). Tur-ul are aceleași id-uri ca înainte de §7, deci single round robin =
 * prima jumătate a programului vechi; `legs: 2` adaugă returul (formatul vechi).
 */
export function buildRoundRobinSchedule(region: string, legs: 1 | 2): SeriesDefinition[] {
  const regionTeams = getRegionTeams(region);
  if (regionTeams.length < 2) return [];

  const rotation: (Team | null)[] = [...regionTeams];
  if (rotation.length % 2 !== 0) rotation.push(null); // bye
  const roundsPerLeg = rotation.length - 1;
  const matchesPerRound = rotation.length / 2;
  const firstLeg: SeriesDefinition[] = [];
  let current = [...rotation];

  for (let roundIndex = 0; roundIndex < roundsPerLeg; roundIndex += 1) {
    for (let matchIndex = 0; matchIndex < matchesPerRound; matchIndex += 1) {
      const left = current[matchIndex];
      const right = current[current.length - 1 - matchIndex];
      if (!left || !right) continue;
      firstLeg.push({
        id: `${region}-round-${roundIndex + 1}-match-${matchIndex + 1}-leg-1-${left.slug}-${right.slug}`,
        region,
        bestOf: 3,
        competition: leagueCompetition(region),
        stage: "regular",
        stageLabel: `Round ${roundIndex + 1}`,
        leftTeamSlug: left.slug,
        rightTeamSlug: right.slug,
        round: roundIndex + 1,
        leg: 1,
      });
    }
    const fixed = current[0];
    const rest = current.slice(1);
    rest.unshift(rest.pop()!);
    current = [fixed, ...rest];
  }
  if (legs === 1) return firstLeg;

  const secondLeg = firstLeg.map((series, index) => ({
    ...series,
    id: `${region}-round-${series.round + roundsPerLeg}-match-${(index % matchesPerRound) + 1}-leg-2-${series.rightTeamSlug}-${series.leftTeamSlug}`,
    stageLabel: `Round ${series.round + roundsPerLeg}`,
    leftTeamSlug: series.rightTeamSlug,
    rightTeamSlug: series.leftTeamSlug,
    round: series.round + roundsPerLeg,
    leg: 2,
  }));
  return [...firstLeg, ...secondLeg];
}

/**
 * Clasamentul sezonului regulat (doar seriile din `schedule`).
 * Departajarea (§7.2): serii câștigate → diferența de jocuri → meciul direct (între echipele încă la egalitate) →
 * seed-ul de la început de split (`sortOrder`). Formatul vechi păstrează departajarea de dinainte (victorii,
 * înfrângeri, `sortOrder`), ca seeding-ul unui playoff deja început să nu se schimbe.
 */
export function buildStandings(region: string, schedule: SeriesDefinition[], seriesState: SeriesState, mode: SplitFormatMode): StandingRow[] {
  const rows = getRegionTeams(region).map((team) => ({ team, wins: 0, losses: 0, gameWins: 0, gameLosses: 0 }));
  const bySlug = new Map(rows.map((row) => [row.team.slug, row]));
  // Meciul direct: serii câștigate de A contra lui B.
  const headToHead = new Map<string, number>();
  for (const series of schedule) {
    const result = seriesState[series.id];
    const left = bySlug.get(series.leftTeamSlug);
    const right = bySlug.get(series.rightTeamSlug);
    if (!result || !left || !right) continue;
    const leftWon = result.winnerTeamSlug === series.leftTeamSlug;
    const [winner, loser] = leftWon ? [left, right] : [right, left];
    winner.wins += 1;
    loser.losses += 1;
    left.gameWins += result.leftWins;
    left.gameLosses += result.rightWins;
    right.gameWins += result.rightWins;
    right.gameLosses += result.leftWins;
    const key = `${winner.team.slug}>${loser.team.slug}`;
    headToHead.set(key, (headToHead.get(key) ?? 0) + 1);
  }

  if (mode === "legacy") {
    return [...rows].sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.team.sortOrder - b.team.sortOrder);
  }

  const diff = (row: StandingRow) => row.gameWins - row.gameLosses;
  const sorted = [...rows].sort((a, b) => b.wins - a.wins || diff(b) - diff(a) || a.team.sortOrder - b.team.sortOrder);
  // Grupurile la egalitate pe serii și diferență: ordonate după seriile câștigate contra celorlalți din grup.
  const result: StandingRow[] = [];
  for (let start = 0; start < sorted.length; ) {
    let end = start + 1;
    while (end < sorted.length && sorted[end].wins === sorted[start].wins && diff(sorted[end]) === diff(sorted[start])) end += 1;
    const group = sorted.slice(start, end);
    if (group.length > 1) {
      const h2h = (row: StandingRow) =>
        group.reduce((sum, other) => sum + (other === row ? 0 : headToHead.get(`${row.team.slug}>${other.team.slug}`) ?? 0), 0);
      group.sort((a, b) => h2h(b) - h2h(a) || a.team.sortOrder - b.team.sortOrder);
    }
    result.push(...group);
    start = end;
  }
  return result;
}

// ─── Playoff-ul ──────────────────────────────────────────────────────────────
export type ResolvedBracketMatch = {
  template: BracketMatchTemplate;
  /** Lipsește cât timp una dintre echipe nu e încă decisă. */
  series: SeriesDefinition | null;
  result: SeriesResult | null;
  winnerSlug: string | null;
  loserSlug: string | null;
};

export function playoffSeriesId(region: string, key: string, leftSlug: string, rightSlug: string) {
  return `${region}-playoff-${key}-${leftSlug}-${rightSlug}`;
}

/** Bracket-ul cu echipele cunoscute până acum. `seeds[0]` = locul 1 din sezonul regulat. */
export function resolveBracket(region: string, format: LeagueFormat, seeds: string[], seriesState: SeriesState): ResolvedBracketMatch[] {
  const bracket: BracketTemplate = format.bracket;
  const resolved = new Map<string, ResolvedBracketMatch>();
  const teamFrom = (source: BracketSource): string | null => {
    if ("seed" in source) return seeds[source.seed - 1] ?? null;
    const match = resolved.get("winnerOf" in source ? source.winnerOf : source.loserOf);
    if (!match) return null;
    return "winnerOf" in source ? match.winnerSlug : match.loserSlug;
  };
  // Șabloanele sunt în ordinea rundelor: sursele unui meci sunt mereu rezolvate înaintea lui.
  for (const template of [...bracket.matches].sort((a, b) => a.round - b.round)) {
    const left = teamFrom(template.left);
    const right = teamFrom(template.right);
    const series: SeriesDefinition | null =
      left && right
        ? {
            id: playoffSeriesId(region, template.key, left, right),
            region,
            bestOf: format.playoffBestOf,
            competition: leagueCompetition(region),
            stage: "playoff",
            stageLabel: bracket.id === "legacy-single-8" ? "Playoff" : template.label,
            leftTeamSlug: left,
            rightTeamSlug: right,
            round: template.round,
            leg: 1,
          }
        : null;
    const result = series ? seriesState[series.id] ?? null : null;
    const winnerSlug = result ? result.winnerTeamSlug : null;
    const loserSlug = result && series ? (result.winnerTeamSlug === series.leftTeamSlug ? series.rightTeamSlug : series.leftTeamSlug) : null;
    resolved.set(template.key, { template, series, result, winnerSlug, loserSlug });
  }
  return bracket.matches.map((template) => resolved.get(template.key)!);
}

export function getRoundCount(format: LeagueFormat) {
  return Math.max(...format.bracket.matches.map((match) => match.round));
}

export const isRoundComplete = (matches: ResolvedBracketMatch[], round: number) =>
  matches.filter((match) => match.template.round === round).every((match) => Boolean(match.result));

/** Prima rundă cu un meci nejucat (null = playoff-ul s-a terminat). */
export function getCurrentPlayoffRound(format: LeagueFormat, matches: ResolvedBracketMatch[]): number | null {
  for (let round = 1; round <= getRoundCount(format); round += 1) if (!isRoundComplete(matches, round)) return round;
  return null;
}

export function getPlayoffChampionSlug(format: LeagueFormat, matches: ResolvedBracketMatch[]): string | null {
  return matches.find((match) => match.template.key === format.bracket.finalKey)?.winnerSlug ?? null;
}

/** Unde merge echipa după meci (§7.3 pct. 4): „Upper Final”, „Grand Final”; null = eliminată. */
function nextStageAfter(format: LeagueFormat, key: string, outcome: "winner" | "loser"): string | null {
  const next = format.bracket.matches.find((match) =>
    [match.left, match.right].some((source) => (outcome === "winner" ? "winnerOf" in source && source.winnerOf === key : "loserOf" in source && source.loserOf === key)),
  );
  return next ? next.label : null;
}

/** Liniile din dialogul unei runde: rezultatul și unde merge fiecare echipă. */
export function describeRoundResults(format: LeagueFormat, matches: ResolvedBracketMatch[], round: number, teamsBySlug: Record<string, Team>): string[] {
  const legacy = format.bracket.id === "legacy-single-8";
  const inRound = matches.filter((match) => match.template.round === round && match.series && match.result);
  // Eticheta meciului doar când runda amestecă upper și lower (altfel e chiar titlul dialogului).
  const mixed = new Set(inRound.map((match) => match.template.label)).size > 1;
  return inRound
    .map((match) => {
      const series = match.series!;
      const result = match.result!;
      const name = (slug: string) => teamsBySlug[slug]?.abbreviation ?? slug;
      const score = `${name(series.leftTeamSlug)} ${result.leftWins} - ${result.rightWins} ${name(series.rightTeamSlug)}`;
      if (legacy || match.template.key === format.bracket.finalKey) return score;
      const winnerNext = nextStageAfter(format, match.template.key, "winner");
      const loserNext = nextStageAfter(format, match.template.key, "loser");
      const winnerText = `${name(match.winnerSlug!)} → ${winnerNext ?? "?"}`;
      const loserText = loserNext ? `${name(match.loserSlug!)} → ${loserNext}` : `${name(match.loserSlug!)} eliminated`;
      return `${mixed ? `${match.template.label}: ` : ""}${score} (${winnerText}, ${loserText})`;
    });
}
