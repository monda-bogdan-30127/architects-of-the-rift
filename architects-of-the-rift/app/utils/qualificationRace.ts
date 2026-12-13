// QUALIFICATION_RACE §4.4 — cine se apropie de calificarea la următoarea internațională. Funcții pure (fără window),
// ca leagueBracket.ts: statusul din sezonul regulat (conservator, doar din serii câștigate), statusul exact din playoff
// (toate rezultatele posibile ale meciurilor rămase) și vederea sincronizată a celorlalte ligi (§5, fără spoilere).

import type { BracketSource, BracketTemplate, LeagueFormat, SplitFormatMode } from "@/app/data/leagueFormats";
import type { QualifiedTeam } from "./internationalBracket";
import { getLeaguePlacings } from "./internationalBracket";
import {
  buildStandings,
  getCurrentPlayoffRound,
  getRoundCount,
  playoffSeriesId,
  resolveBracket,
  type ResolvedBracketMatch,
  type SeriesDefinition,
  type SeriesResult,
  type SeriesState,
} from "./leagueBracket";

const modeOf = (format: LeagueFormat): SplitFormatMode => (format.bracket.id === "legacy-single-8" ? "legacy" : "current");

// ─── Sezonul regulat ─────────────────────────────────────────────────────────
export type RegularStatus = "clinched" | "eliminated" | "race";

export type RegularRaceRow = {
  slug: string;
  rank: number;
  wins: number;
  losses: number;
  gameWins: number;
  gameLosses: number;
  /** Victoriile curente plus seriile rămase. */
  maxWins: number;
  status: RegularStatus;
};

/**
 * Clasamentul cu statusul fiecărei echipe (§4.2). Conservator, doar din serii câștigate, fără departajări:
 * - „Playoffs clinched”: cel mult N − 1 alte echipe pot ajunge la cel puțin victoriile ei;
 * - „Eliminated”: cel puțin N echipe au deja mai multe victorii decât poate face ea.
 */
export function regularSeasonRace(region: string, schedule: SeriesDefinition[], seriesState: SeriesState, format: LeagueFormat): RegularRaceRow[] {
  const standings = buildStandings(region, schedule, seriesState, modeOf(format));
  const remaining = new Map<string, number>();
  for (const series of schedule) {
    if (seriesState[series.id]) continue;
    remaining.set(series.leftTeamSlug, (remaining.get(series.leftTeamSlug) ?? 0) + 1);
    remaining.set(series.rightTeamSlug, (remaining.get(series.rightTeamSlug) ?? 0) + 1);
  }
  const playoffTeams = format.bracket.teams;
  const rows = standings.map((row, index) => ({
    slug: row.team.slug,
    rank: index + 1,
    wins: row.wins,
    losses: row.losses,
    gameWins: row.gameWins,
    gameLosses: row.gameLosses,
    maxWins: row.wins + (remaining.get(row.team.slug) ?? 0),
    status: "race" as RegularStatus,
  }));
  for (const row of rows) {
    const canReach = rows.filter((other) => other !== row && other.maxWins >= row.wins).length;
    const alreadyAbove = rows.filter((other) => other.wins > row.maxWins).length;
    row.status = canReach <= playoffTeams - 1 ? "clinched" : alreadyAbove >= playoffTeams ? "eliminated" : "race";
  }
  return rows;
}

/** Câte locuri din playoff încep în upper bracket (seed-urile din meciurile de upper din runda 1). */
export function upperBracketSeeds(template: BracketTemplate): number {
  return template.matches
    .filter((match) => match.bracket === "upper" && match.round === 1)
    .flatMap((match) => [match.left, match.right])
    .filter((source) => "seed" in source).length;
}

// ─── Playoff-ul ──────────────────────────────────────────────────────────────
export type PlayoffStatus = "qualified" | "out" | "race";

export type PlayoffOutlook = {
  slug: string;
  /** Locul din sezonul regulat (1 = primul). */
  seed: number;
  inPlayoff: boolean;
  status: PlayoffStatus;
  /** Calificată în toate combinațiile în care câștigă următoarea serie. */
  winAndIn: boolean;
  /** Necalificată în toate combinațiile în care pierde următoarea serie. */
  oneLossFromOut: boolean;
  /** Următoarea serie (eticheta și cheia din bracket), dacă mai are una. */
  nextMatchLabel: string | null;
  nextMatchKey: string | null;
  /** „Upper Final”, „Out — Lower Round 1”, „Champion”, „Missed playoffs”. */
  position: string;
  /** Locul de calificare, când e același în toate combinațiile (pentru „Qualified · LCK's 1st seed”). */
  guaranteedSeed: QualifiedTeam | null;
};

/** Regula de calificare a ligii: din locurile din playoff, echipele calificate (cu `regionQualifiers`). */
export type QualifyRule = (placings: string[]) => QualifiedTeam[];

const seedKey = (team: QualifiedTeam) => `${team.via}:${team.leagueSeed}`;

/**
 * Statusul exact din playoff (§4.3): toate rezultatele posibile ale meciurilor rămase (cel mult 2^14 la `double-8`).
 * `standingsOrder` = clasamentul sezonului regulat (toate echipele; primele N intră în playoff).
 */
export function playoffOutlook(region: string, format: LeagueFormat, standingsOrder: string[], seriesState: SeriesState, qualify: QualifyRule): PlayoffOutlook[] {
  const template = format.bracket;
  const seeds = standingsOrder.slice(0, template.teams);
  const real = resolveBracket(region, format, seeds, seriesState);
  const templates = [...template.matches].sort((a, b) => a.round - b.round);
  const realByKey = new Map(real.map((match) => [match.template.key, match]));
  const unplayed = templates.filter((match) => !realByKey.get(match.key)?.result);
  const bitOf = new Map(unplayed.map((match, index) => [match.key, index]));

  // Echipa de pe o parte a unui meci nejucat, dacă e deja cunoscută din rezultatele reale.
  const knownSide = (source: BracketSource): string | null => {
    if ("seed" in source) return seeds[source.seed - 1] ?? null;
    const match = realByKey.get("winnerOf" in source ? source.winnerOf : source.loserOf);
    if (!match?.result) return null;
    return "winnerOf" in source ? match.winnerSlug : match.loserSlug;
  };
  // Următoarea serie a fiecărei echipe: primul meci nejucat în care apare deja.
  const next = new Map<string, { key: string; side: "left" | "right"; label: string }>();
  for (const match of unplayed) {
    for (const side of ["left", "right"] as const) {
      const slug = knownSide(match[side]);
      if (slug && !next.has(slug)) next.set(slug, { key: match.key, side, label: match.label });
    }
  }

  type Tally = { total: number; qualified: number; winTotal: number; winQualified: number; lossTotal: number; lossOut: number; seeds: Set<string>; seed: QualifiedTeam | null };
  const tallies = new Map<string, Tally>(
    standingsOrder.map((slug) => [slug, { total: 0, qualified: 0, winTotal: 0, winQualified: 0, lossTotal: 0, lossOut: 0, seeds: new Set<string>(), seed: null }]),
  );
  const dummyResult = {} as SeriesResult;
  const combos = 2 ** unplayed.length;
  const outcome = new Map<string, { winner: string; loser: string }>();
  const matches: ResolvedBracketMatch[] = templates.map((entry) => ({ template: entry, series: null, result: null, winnerSlug: null, loserSlug: null }));
  const slugFrom = (source: BracketSource) => {
    if ("seed" in source) return seeds[source.seed - 1];
    const match = outcome.get("winnerOf" in source ? source.winnerOf : source.loserOf)!;
    return "winnerOf" in source ? match.winner : match.loser;
  };

  for (let mask = 0; mask < combos; mask += 1) {
    outcome.clear();
    templates.forEach((entry, index) => {
      const left = slugFrom(entry.left);
      const right = slugFrom(entry.right);
      const bit = bitOf.get(entry.key);
      let winner: string;
      let result: SeriesResult;
      if (bit === undefined) {
        result = seriesState[playoffSeriesId(region, entry.key, left, right)];
        winner = result.winnerTeamSlug;
      } else {
        winner = mask & (1 << bit) ? right : left;
        result = dummyResult;
      }
      const loser = winner === left ? right : left;
      outcome.set(entry.key, { winner, loser });
      const match = matches[index];
      match.result = result;
      match.winnerSlug = winner;
      match.loserSlug = loser;
    });
    const placings = getLeaguePlacings(template, matches, standingsOrder);
    if (!placings) continue;
    const qualified = new Map(qualify(placings).map((team) => [team.slug, team]));
    for (const [slug, tally] of tallies) {
      const team = qualified.get(slug);
      tally.total += 1;
      if (team) {
        tally.qualified += 1;
        tally.seeds.add(seedKey(team));
        tally.seed = team;
      }
      const upcoming = next.get(slug);
      if (!upcoming) continue;
      const bit = bitOf.get(upcoming.key)!;
      const won = Boolean(mask & (1 << bit)) === (upcoming.side === "right");
      if (won) {
        tally.winTotal += 1;
        if (team) tally.winQualified += 1;
      } else {
        tally.lossTotal += 1;
        if (!team) tally.lossOut += 1;
      }
    }
  }

  return standingsOrder.map((slug, index) => {
    const tally = tallies.get(slug)!;
    const inPlayoff = index < template.teams;
    const status: PlayoffStatus = tally.qualified === tally.total ? "qualified" : tally.qualified === 0 ? "out" : "race";
    const upcoming = next.get(slug) ?? null;
    return {
      slug,
      seed: index + 1,
      inPlayoff,
      status,
      winAndIn: status === "race" && tally.winTotal > 0 && tally.winQualified === tally.winTotal,
      oneLossFromOut: status === "race" && tally.lossTotal > 0 && tally.lossOut === tally.lossTotal,
      nextMatchLabel: upcoming?.label ?? null,
      nextMatchKey: upcoming?.key ?? null,
      position: inPlayoff ? describePosition(template, real, slug, upcoming?.label ?? null) : "Missed playoffs",
      guaranteedSeed: status === "qualified" && tally.seeds.size === 1 ? tally.seed : null,
    };
  });
}

function describePosition(template: BracketTemplate, real: ResolvedBracketMatch[], slug: string, nextLabel: string | null): string {
  const final = real.find((match) => match.template.key === template.finalKey);
  if (final?.winnerSlug === slug) return "Champion";
  if (final?.loserSlug === slug) return "Runner-up";
  if (nextLabel) return nextLabel;
  const lost = real.find(
    (match) => match.loserSlug === slug && !template.matches.some((other) => [other.left, other.right].some((source) => "loserOf" in source && source.loserOf === match.template.key)),
  );
  return lost ? `Out — ${lost.template.label}` : "";
}

// ─── Momentul tabelului (§4.1) și vederea sincronizată (§5) ─────────────────
/** Câte runde din sezonul regulat sunt complete (toate seriile jucate), de la prima. */
export function completeRegularRounds(schedule: SeriesDefinition[], seriesState: SeriesState): number {
  const rounds = Math.max(0, ...schedule.map((series) => series.round));
  for (let round = 1; round <= rounds; round += 1) {
    if (schedule.some((series) => series.round === round && !seriesState[series.id])) return round - 1;
  }
  return rounds;
}

export function regularRoundCount(schedule: SeriesDefinition[]): number {
  return Math.max(0, ...schedule.map((series) => series.round));
}

/** Câte runde de playoff sunt complete (0 înainte de playoff). */
export function completePlayoffRounds(format: LeagueFormat, matches: ResolvedBracketMatch[]): number {
  const current = getCurrentPlayoffRound(format, matches);
  return current === null ? getRoundCount(format) : current - 1;
}

/** Unde e liga: sezonul regulat (rundele complete), playoff-ul (rundele complete) sau gata. */
export type LeagueProgress =
  | { stage: "regular"; rounds: number; totalRounds: number; playedFraction: number }
  | { stage: "playoff"; rounds: number; totalRounds: number }
  | { stage: "done" };

export function leagueProgress(region: string, format: LeagueFormat, schedule: SeriesDefinition[], seriesState: SeriesState): LeagueProgress {
  const played = schedule.filter((series) => seriesState[series.id]).length;
  if (played < schedule.length) {
    return { stage: "regular", rounds: completeRegularRounds(schedule, seriesState), totalRounds: regularRoundCount(schedule), playedFraction: schedule.length ? played / schedule.length : 0 };
  }
  const order = buildStandings(region, schedule, seriesState, modeOf(format)).map((row) => row.team.slug);
  const matches = resolveBracket(region, format, order.slice(0, format.bracket.teams), seriesState);
  const rounds = completePlayoffRounds(format, matches);
  return rounds >= getRoundCount(format) ? { stage: "done" } : { stage: "playoff", rounds, totalRounds: getRoundCount(format) };
}

/** Ce poate arăta o ligă (§5): până la runda `k` a sezonului regulat, până la runda `r` a playoff-ului, sau tot. */
export type SyncTarget = { stage: "regular"; rounds: number } | { stage: "playoff"; rounds: number } | { stage: "all" };

/**
 * Ținta pentru celelalte ligi, din progresul userului: în sezonul regulat, fracțiunea de serii jucate × rundele ligii;
 * în playoff, fracțiunea de runde terminate × rundele bracket-ului ei; după finala userului, tot.
 */
export function syncTargetFor(user: LeagueProgress, otherSchedule: SeriesDefinition[], otherFormat: LeagueFormat): SyncTarget {
  if (user.stage === "done") return { stage: "all" };
  if (user.stage === "regular") return { stage: "regular", rounds: Math.floor(user.playedFraction * regularRoundCount(otherSchedule)) };
  return { stage: "playoff", rounds: Math.floor((user.rounds / user.totalRounds) * getRoundCount(otherFormat)) };
}

export type SyncedLeague = {
  /** Starea seriilor ligii până la momentul arătat (seriile de după el lipsesc). */
  seriesState: SeriesState;
  progress: LeagueProgress;
};

/**
 * Liga văzută la ținta dată. Dacă worker-ul e în urmă, ultima rundă completă pe care o are (progresul spune runda
 * reală).
 */
export function syncLeague(region: string, format: LeagueFormat, schedule: SeriesDefinition[], seriesState: SeriesState, target: SyncTarget): SyncedLeague {
  const own = leagueProgress(region, format, schedule, seriesState);
  if (target.stage === "all" && own.stage === "done") return { seriesState, progress: own };
  // Sezonul regulat: până la runda k (sau ultima completă, dacă worker-ul e în urmă).
  if (target.stage === "regular" || own.stage === "regular") {
    const wanted = target.stage === "regular" ? target.rounds : regularRoundCount(schedule);
    const rounds = Math.min(wanted, completeRegularRounds(schedule, seriesState));
    const state: SeriesState = {};
    for (const series of schedule) if (series.round <= rounds && seriesState[series.id]) state[series.id] = seriesState[series.id];
    const totalRounds = regularRoundCount(schedule);
    if (rounds < totalRounds) {
      const played = schedule.filter((series) => state[series.id]).length;
      return { seriesState: state, progress: { stage: "regular", rounds, totalRounds, playedFraction: schedule.length ? played / schedule.length : 0 } };
    }
    if (target.stage === "regular") return { seriesState: state, progress: { stage: "playoff", rounds: 0, totalRounds: getRoundCount(format) } };
  }
  // Playoff-ul: sezonul regulat întreg, rundele de playoff până la r (sau ultima completă).
  const order = buildStandings(region, schedule, seriesState, modeOf(format)).map((row) => row.team.slug);
  const matches = resolveBracket(region, format, order.slice(0, format.bracket.teams), seriesState);
  const available = completePlayoffRounds(format, matches);
  const rounds = target.stage === "playoff" ? Math.min(target.rounds, available) : available;
  const state: SeriesState = {};
  for (const series of schedule) if (seriesState[series.id]) state[series.id] = seriesState[series.id];
  for (const match of matches) if (match.series && match.result && match.template.round <= rounds) state[match.series.id] = match.result;
  const totalRounds = getRoundCount(format);
  return { seriesState: state, progress: rounds >= totalRounds ? { stage: "done" } : { stage: "playoff", rounds, totalRounds } };
}
