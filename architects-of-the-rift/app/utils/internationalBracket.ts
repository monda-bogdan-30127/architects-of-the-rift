// INTERNATIONALS §4 — logica turneelor internaționale: calificarea din ligi (§4.1), grupele First Stand (§4.2),
// Play-In-ul și bracket-ul MSI (§4.3), Swiss-ul și knockout-ul de la Worlds (§4.4), clasamentul regiunilor.
// Funcții pure, fără React și fără localStorage (testate de scripts/international-formats.ts).
//
// Starea unui turneu (`InternationalState`) ține echipele calificate, seed-urile și tragerile la sorți deja făcute.
// `resolveInternational` derivă din ea și din `rift-series-state` seriile, clasamentele și locurile finale; când o
// etapă nouă poate începe, face tragerea la sorți (RNG determinist, seed `<turneu>-<an>`) și o adaugă în stare, ca să
// fie salvată și să nu se schimbe după reîncărcare.

import type { BracketSource, BracketTemplate } from "@/app/data/leagueFormats";
import {
  FIRST_STAND_GROUPS,
  GSL_4,
  INTERNATIONAL_FORMATS,
  INTERNATIONAL_REGIONS,
  MSI_BRACKET,
  MSI_DIRECT_SECOND_SEEDS,
  MSI_PLAY_IN_THIRD_SEEDS,
  SINGLE_ELIMINATION_4,
  SINGLE_ELIMINATION_8,
  SWISS_FORMAT,
  type InternationalId,
  type InternationalPhase,
  type InternationalRegion,
} from "@/app/data/internationalFormats";
import type { SeriesBestOf } from "@/app/draft-engine/draftTypes";
import type { GameStage } from "@/app/draft-engine/gameLogStorage";
import type { ResolvedBracketMatch, SeriesDefinition, SeriesResult, SeriesState } from "./leagueBracket";

// ─── RNG determinist ─────────────────────────────────────────────────────────
function hashString(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Mulberry32 cu seed din text: aceeași tragere la sorți la fiecare reîncărcare. */
export function createRng(seed: string): () => number {
  let state = hashString(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed-ul unei trageri: `<turneu>-<an>:<tragere>`. */
export const drawSeed = (id: InternationalId, year: number, draw: string) => `${id}-${year}:${draw}`;

const pick = <T,>(items: T[], rng: () => number): T => items[Math.floor(rng() * items.length)];

// ─── §4.1 Locurile din playoff-ul ligii ─────────────────────────────────────
/**
 * Locurile din playoff, de la campioană în jos: învinsa din finală, apoi echipele eliminate în rundele mai târzii
 * înaintea celor eliminate mai devreme. La aceeași rundă decide locul din sezonul regulat (`seeds`). Echipele din afara
 * playoff-ului urmează în ordinea sezonului regulat. `null` cât timp playoff-ul nu s-a terminat.
 */
export function getLeaguePlacings(template: BracketTemplate, matches: ResolvedBracketMatch[], seeds: string[]): string[] | null {
  const final = matches.find((match) => match.template.key === template.finalKey);
  if (!final?.winnerSlug || matches.some((match) => !match.result)) return null;
  const eliminated: { slug: string; round: number; seedIndex: number }[] = [];
  for (const match of matches) {
    if (!match.loserSlug || continuesAfterLoss(template, match.template.key)) continue;
    eliminated.push({ slug: match.loserSlug, round: match.template.round, seedIndex: seeds.indexOf(match.loserSlug) });
  }
  eliminated.sort((a, b) => b.round - a.round || a.seedIndex - b.seedIndex);
  const placed = [final.winnerSlug, ...eliminated.map((entry) => entry.slug)];
  return [...placed, ...seeds.filter((slug) => !placed.includes(slug))];
}

const continuesAfterLoss = (template: BracketTemplate, key: string) =>
  template.matches.some((match) => [match.left, match.right].some((source) => "loserOf" in source && source.loserOf === key));

// ─── Tipuri ──────────────────────────────────────────────────────────────────
export type QualifiedTeam = {
  slug: string;
  region: InternationalRegion;
  /** Locul printre echipele calificate ale ligii (1 = „LCK's 1st seed”); 0 = câștigătoarea MSI la Worlds. */
  leagueSeed: number;
  via: "league" | "msi-champion" | "msi-extra";
};

export type InternationalState = {
  id: InternationalId;
  year: number;
  teams: QualifiedTeam[];
  /** Grupele GSL, în ordinea seed-urilor 1–4: First Stand „A” și „B”, MSI „play-in”. */
  groups: Record<string, string[]>;
  /** MSI: seed-urile 1–6 din Bracket Stage. Worlds: ordinea pentru runda 1 din Swiss (§4.4). */
  seeding: string[];
  /** Clasamentul regiunilor folosit la seeding: First Stand pentru MSI, MSI pentru Worlds. */
  priorRegionRanking: InternationalRegion[] | null;
  /** Tragerile la sorți făcute până acum: perechi aplatizate (Swiss) sau pozițiile din tablou. */
  draws: Record<string, string[]>;
};

export type InternationalSeries = SeriesDefinition & {
  phase: InternationalPhase;
  /** Cheia meciului în etapă: „winners”, „r3-m2”, „qf1”. */
  matchKey: string;
  /** Grupa (First Stand) sau „play-in” (MSI). */
  group?: string;
};

export type Placement = {
  slug: string;
  /** Locul în turneu (egal pentru echipele eliminate în aceeași rundă): 1, 2, 3, 5 … */
  place: number;
  /** „Champion”, „Runner-up”, „Semifinals”, „Lower Round 2”, „Group Stage”, „Swiss Stage (2-3)”. */
  label: string;
  /** Locul în grupă (First Stand), departajarea între semifinaliste. */
  groupPlace?: number;
  gameDiff: number;
};

export type GroupRow = { slug: string; wins: number; losses: number; gameWins: number; gameLosses: number; place: number | null };
export type SwissRow = { slug: string; wins: number; losses: number; status: "alive" | "advanced" | "eliminated" };

export type InternationalView = {
  /** Seriile cu echipele cunoscute, jucate sau nu, în ordinea programului. */
  series: InternationalSeries[];
  /** Prima etapă neterminată; null = turneul s-a terminat. */
  currentPhase: InternationalPhase | null;
  groupTables: { name: string; rows: GroupRow[] }[];
  swissTable: SwissRow[] | null;
  /** Echipele eliminate (pe măsură ce ies) și, la final, toate. */
  placements: Placement[];
  championSlug: string | null;
  runnerUpSlug: string | null;
  finalSeriesId: string | null;
  /** Clasamentul regiunilor (§4.2), după ce turneul s-a terminat. */
  regionRanking: InternationalRegion[] | null;
};

const competition = (id: InternationalId) => ({ type: "international" as const, id });

function seriesId(state: InternationalState, phaseKey: string, matchKey: string, left: string, right: string) {
  return `${state.id}-${state.year}-${phaseKey}-${matchKey}-${left}-${right}`;
}

const regionOf = (state: InternationalState) => {
  const map = new Map(state.teams.map((team) => [team.slug, team.region]));
  return (slug: string) => map.get(slug);
};

// ─── Rezolvarea unui șablon de bracket ───────────────────────────────────────
type TemplateContext = {
  state: InternationalState;
  phase: InternationalPhase;
  phaseKey: string;
  roundOffset: number;
  stage: GameStage;
  group?: string;
  label: (templateLabel: string) => string;
};

function resolveTemplate(
  template: BracketTemplate,
  seeds: (string | null)[],
  seriesState: SeriesState,
  context: TemplateContext,
): { matches: ResolvedBracketMatch[]; series: InternationalSeries[] } {
  const resolved = new Map<string, ResolvedBracketMatch>();
  const series: InternationalSeries[] = [];
  const teamFrom = (source: BracketSource): string | null => {
    if ("seed" in source) return seeds[source.seed - 1] ?? null;
    const match = resolved.get("winnerOf" in source ? source.winnerOf : source.loserOf);
    if (!match) return null;
    return "winnerOf" in source ? match.winnerSlug : match.loserSlug;
  };
  for (const template_ of [...template.matches].sort((a, b) => a.round - b.round)) {
    const left = teamFrom(template_.left);
    const right = teamFrom(template_.right);
    let definition: InternationalSeries | null = null;
    if (left && right) {
      definition = {
        id: seriesId(context.state, context.phaseKey, template_.key, left, right),
        region: context.state.id,
        bestOf: INTERNATIONAL_FORMATS[context.state.id].bestOf,
        competition: competition(context.state.id),
        stage: context.stage,
        stageLabel: context.label(template_.label),
        leftTeamSlug: left,
        rightTeamSlug: right,
        round: context.roundOffset + template_.round,
        leg: 1,
        phase: context.phase,
        matchKey: template_.key,
        ...(context.group ? { group: context.group } : {}),
      };
      series.push(definition);
    }
    const result = definition ? seriesState[definition.id] ?? null : null;
    const winnerSlug = result ? result.winnerTeamSlug : null;
    const loserSlug = result && definition ? (winnerSlug === definition.leftTeamSlug ? definition.rightTeamSlug : definition.leftTeamSlug) : null;
    resolved.set(template_.key, { template: template_, series: definition, result, winnerSlug, loserSlug });
  }
  return { matches: template.matches.map((match) => resolved.get(match.key)!), series };
}

const matchByKey = (matches: ResolvedBracketMatch[], key: string) => matches.find((match) => match.template.key === key)!;
const isComplete = (matches: ResolvedBracketMatch[]) => matches.every((match) => Boolean(match.result));

/** Locul unei echipe eliminate într-un șablon: 1 + câte echipe termină sigur peste ea (§4.1, aplicat turneului). */
function eliminationPlace(template: BracketTemplate, key: string): number {
  const round = template.matches.find((match) => match.key === key)?.round ?? 0;
  const later = template.matches.filter((match) => match.round > round && !continuesAfterLoss(template, match.key)).length;
  return 2 + later;
}

/** Locurile 1..4 dintr-o grupă GSL terminată (sau parțial: null unde nu se știe încă). */
function gslPlaces(matches: ResolvedBracketMatch[]): (string | null)[] {
  return [
    matchByKey(matches, "winners").winnerSlug,
    matchByKey(matches, "decider").winnerSlug,
    matchByKey(matches, "decider").loserSlug,
    matchByKey(matches, "elimination").loserSlug,
  ];
}

function groupTable(name: string, slugs: string[], matches: ResolvedBracketMatch[]): { name: string; rows: GroupRow[] } {
  const places = gslPlaces(matches);
  const rows: GroupRow[] = slugs.map((slug) => ({ slug, wins: 0, losses: 0, gameWins: 0, gameLosses: 0, place: null }));
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  for (const match of matches) {
    if (!match.series || !match.result) continue;
    applyResult(bySlug.get(match.series.leftTeamSlug), bySlug.get(match.series.rightTeamSlug), match.series, match.result);
  }
  places.forEach((slug, index) => {
    if (slug) bySlug.get(slug)!.place = index + 1;
  });
  rows.sort((a, b) => (a.place ?? 9) - (b.place ?? 9) || b.wins - a.wins || a.losses - b.losses || slugs.indexOf(a.slug) - slugs.indexOf(b.slug));
  return { name, rows };
}

function applyResult(
  left: { wins: number; losses: number; gameWins: number; gameLosses: number } | undefined,
  right: { wins: number; losses: number; gameWins: number; gameLosses: number } | undefined,
  series: SeriesDefinition,
  result: SeriesResult,
) {
  if (!left || !right) return;
  const leftWon = result.winnerTeamSlug === series.leftTeamSlug;
  (leftWon ? left : right).wins += 1;
  (leftWon ? right : left).losses += 1;
  left.gameWins += result.leftWins;
  left.gameLosses += result.rightWins;
  right.gameWins += result.rightWins;
  right.gameLosses += result.leftWins;
}

// ─── Clasamentul regiunilor (§4.2, la fel la MSI) ───────────────────────────
type TeamRankKey = { place: number; groupPlace: number; gameDiff: number };

const compareTeamKeys = (a: TeamRankKey, b: TeamRankKey) => a.place - b.place || a.groupPlace - b.groupPlace || b.gameDiff - a.gameDiff;

/**
 * Regiunile după cea mai bună echipă (locul în turneu; între semifinaliste: locul din grupă, apoi diferența de
 * jocuri), apoi după a doua echipă, apoi după diferența de jocuri a regiunii. Ultima departajare: ordinea fixă.
 */
export function rankRegions(placements: Placement[], regionOfSlug: (slug: string) => InternationalRegion | undefined): InternationalRegion[] {
  const byRegion = new Map<InternationalRegion, TeamRankKey[]>();
  const gameDiffByRegion = new Map<InternationalRegion, number>();
  for (const placement of placements) {
    const region = regionOfSlug(placement.slug);
    if (!region) continue;
    const keys = byRegion.get(region) ?? [];
    keys.push({ place: placement.place, groupPlace: placement.groupPlace ?? 0, gameDiff: placement.gameDiff });
    byRegion.set(region, keys);
    gameDiffByRegion.set(region, (gameDiffByRegion.get(region) ?? 0) + placement.gameDiff);
  }
  for (const keys of byRegion.values()) keys.sort(compareTeamKeys);
  const worst: TeamRankKey = { place: Number.MAX_SAFE_INTEGER, groupPlace: 0, gameDiff: 0 };
  return [...INTERNATIONAL_REGIONS].sort((a, b) => {
    const keysA = byRegion.get(a) ?? [];
    const keysB = byRegion.get(b) ?? [];
    return (
      compareTeamKeys(keysA[0] ?? worst, keysB[0] ?? worst) ||
      compareTeamKeys(keysA[1] ?? worst, keysB[1] ?? worst) ||
      (gameDiffByRegion.get(b) ?? 0) - (gameDiffByRegion.get(a) ?? 0) ||
      INTERNATIONAL_REGIONS.indexOf(a) - INTERNATIONAL_REGIONS.indexOf(b)
    );
  });
}

function gameDiffs(series: InternationalSeries[], seriesState: SeriesState): Map<string, number> {
  const diffs = new Map<string, number>();
  for (const definition of series) {
    const result = seriesState[definition.id];
    if (!result) continue;
    const delta = result.leftWins - result.rightWins;
    diffs.set(definition.leftTeamSlug, (diffs.get(definition.leftTeamSlug) ?? 0) + delta);
    diffs.set(definition.rightTeamSlug, (diffs.get(definition.rightTeamSlug) ?? 0) - delta);
  }
  return diffs;
}

// ─── Calificarea (§4.2–§4.4) ─────────────────────────────────────────────────
/** Locurile din playoff-ul fiecărei ligi (§4.1), de la locul 1 în jos. */
export type LeaguePlacings = Record<InternationalRegion, string[]>;

/** Ce intră în calificarea la Worlds din MSI: câștigătoarea și clasamentul regiunilor. */
export type MsiOutcome = { champion: { slug: string; region: InternationalRegion }; regionRanking: InternationalRegion[] };

/**
 * Echipele calificate dintr-o singură ligă (dialogul de calificare din §5.1 o știe înaintea celorlalte ligi), cu
 * aceleași reguli ca la crearea turneului. La Worlds include câștigătoarea MSI, dacă e din liga asta.
 */
export function regionQualifiers(id: InternationalId, region: InternationalRegion, regionPlacings: string[], msi?: MsiOutcome): QualifiedTeam[] {
  const slots = INTERNATIONAL_FORMATS[id].slots[region];
  if (id !== "worlds" || !msi) return qualify({ [region]: regionPlacings } as LeaguePlacings, region, slots);
  const extraRegion = msi.regionRanking.find((entry) => entry !== msi.champion.region);
  const quota = slots + (region === extraRegion ? 1 : 0);
  const league = qualify({ [region]: regionPlacings } as LeaguePlacings, region, quota, msi.champion.slug).map((team) =>
    team.leagueSeed > slots ? { ...team, via: "msi-extra" as const } : team,
  );
  return msi.champion.region === region ? [{ slug: msi.champion.slug, region, leagueSeed: 0, via: "msi-champion" }, ...league] : league;
}

function qualify(placings: LeaguePlacings, region: InternationalRegion, count: number, exclude?: string): QualifiedTeam[] {
  return placings[region]
    .filter((slug) => slug !== exclude)
    .slice(0, count)
    .map((slug, index) => ({ slug, region, leagueSeed: index + 1, via: "league" as const }));
}

const findSeed = (teams: QualifiedTeam[], region: InternationalRegion, leagueSeed: number) =>
  teams.find((team) => team.region === region && team.leagueSeed === leagueSeed)!.slug;

/** First Stand: locurile 1 și 2 din fiecare ligă, grupele fixe (LCK și LPL se inversează în anii impari). */
export function createFirstStand(year: number, placings: LeaguePlacings): InternationalState {
  const format = INTERNATIONAL_FORMATS["first-stand"];
  const teams = INTERNATIONAL_REGIONS.flatMap((region) => qualify(placings, region, format.slots[region]));
  const swap = (region: InternationalRegion): InternationalRegion => (year % 2 === 1 ? (region === "lck" ? "lpl" : region === "lpl" ? "lck" : region) : region);
  const groups = Object.fromEntries(
    FIRST_STAND_GROUPS.map((group) => [group.name, group.teams.map(([region, leagueSeed]) => findSeed(teams, swap(region), leagueSeed))]),
  );
  return { id: "first-stand", year, teams, groups, seeding: [], priorRegionRanking: null, draws: {} };
}

/**
 * MSI: locurile 1 și locul 2 din primele două regiuni de la First Stand merg direct în bracket; celelalte locuri 2 și
 * LCK3, LPL3 joacă Play-In-ul (cel mai bun loc 2 cu cel mai slab loc 3 și invers).
 */
export function createMsi(year: number, placings: LeaguePlacings, firstStandRanking: InternationalRegion[]): InternationalState {
  const format = INTERNATIONAL_FORMATS.msi;
  const teams = INTERNATIONAL_REGIONS.flatMap((region) => qualify(placings, region, format.slots[region]));
  const firsts = firstStandRanking.map((region) => findSeed(teams, region, 1));
  const directSeconds = firstStandRanking.slice(0, MSI_DIRECT_SECOND_SEEDS).map((region) => findSeed(teams, region, 2));
  const playInSeconds = firstStandRanking.slice(MSI_DIRECT_SECOND_SEEDS).map((region) => findSeed(teams, region, 2));
  const thirds = firstStandRanking.filter((region) => MSI_PLAY_IN_THIRD_SEEDS.includes(region)).map((region) => findSeed(teams, region, 3));
  return {
    id: "msi",
    year,
    teams,
    groups: { "play-in": [playInSeconds[0], playInSeconds[1], thirds[0], thirds[1]] },
    seeding: [...firsts, ...directSeconds],
    priorRegionRanking: [...firstStandRanking],
    draws: {},
  };
}

/**
 * Worlds: 4/4/3/3 din ligi, plus câștigătoarea MSI (dacă era oricum calificată, liga ei ia următoarea echipă), plus
 * locul în plus pentru cea mai bună regiune de la MSI în afară de a câștigătoarei. Ordinea pentru runda 1 din Swiss:
 * câștigătoarea MSI, apoi după locul în ligă, la egalitate după clasamentul regiunilor de la MSI.
 */
export function createWorlds(
  year: number,
  placings: LeaguePlacings,
  msiChampion: { slug: string; region: InternationalRegion },
  msiRegionRanking: InternationalRegion[],
): InternationalState {
  const msi: MsiOutcome = { champion: msiChampion, regionRanking: msiRegionRanking };
  const all = INTERNATIONAL_REGIONS.flatMap((region) => regionQualifiers("worlds", region, placings[region], msi));
  const teams = [...all.filter((team) => team.via === "msi-champion"), ...all.filter((team) => team.via !== "msi-champion")];
  const seeding = [...teams]
    .sort((a, b) => a.leagueSeed - b.leagueSeed || msiRegionRanking.indexOf(a.region) - msiRegionRanking.indexOf(b.region))
    .map((team) => team.slug);
  return { id: "worlds", year, teams, groups: {}, seeding, priorRegionRanking: [...msiRegionRanking], draws: {} };
}

// ─── Perechi cu cost minim (trageri la sorți cu restricții) ─────────────────
type PairCost = (a: string, b: string) => number;

/** Toate perechile posibile dintr-o listă pară; întoarce una la întâmplare dintre cele cu costul minim. */
export function drawPairs(items: string[], cost: PairCost, rng: () => number): [string, string][] {
  let best = Number.POSITIVE_INFINITY;
  let options: [string, string][][] = [];
  const walk = (rest: string[], acc: [string, string][], total: number) => {
    if (total > best) return;
    if (rest.length === 0) {
      if (total < best) {
        best = total;
        options = [];
      }
      options.push([...acc]);
      return;
    }
    const [first, ...others] = rest;
    for (let index = 0; index < others.length; index += 1) {
      const partner = others[index];
      acc.push([first, partner]);
      walk([...others.slice(0, index), ...others.slice(index + 1)], acc, total + cost(first, partner));
      acc.pop();
    }
  };
  walk(items, [], 0);
  return options.length ? pick(options, rng) : [];
}

/** Fiecare echipă din `top` cu una din `bottom`; una la întâmplare dintre variantele cu cost minim. */
export function drawBipartite(top: string[], bottom: string[], cost: PairCost, rng: () => number): [string, string][] {
  let best = Number.POSITIVE_INFINITY;
  let options: string[][] = [];
  const walk = (index: number, used: boolean[], acc: string[], total: number) => {
    if (total > best) return;
    if (index === top.length) {
      if (total < best) {
        best = total;
        options = [];
      }
      options.push([...acc]);
      return;
    }
    for (let candidate = 0; candidate < bottom.length; candidate += 1) {
      if (used[candidate]) continue;
      used[candidate] = true;
      acc.push(bottom[candidate]);
      walk(index + 1, used, acc, total + cost(top[index], bottom[candidate]));
      acc.pop();
      used[candidate] = false;
    }
  };
  walk(0, bottom.map(() => false), [], 0);
  const chosen = options.length ? pick(options, rng) : [];
  return top.map((slug, index) => [slug, chosen[index]]);
}

const flatten = (pairs: [string, string][]) => pairs.flat();
const unflatten = (flat: string[]): [string, string][] => {
  const pairs: [string, string][] = [];
  for (let index = 0; index + 1 < flat.length; index += 2) pairs.push([flat[index], flat[index + 1]]);
  return pairs;
};

// ─── First Stand ─────────────────────────────────────────────────────────────
function resolveFirstStand(state: InternationalState, seriesState: SeriesState): InternationalView {
  const groupNames = Object.keys(state.groups).sort();
  const groups = groupNames.map((name) => {
    const resolved = resolveTemplate(GSL_4, state.groups[name], seriesState, {
      state,
      phase: "groups",
      phaseKey: `group-${name.toLowerCase()}`,
      roundOffset: 0,
      stage: "regular",
      group: name,
      label: (label) => `Group ${name} · ${label}`,
    });
    return { name, ...resolved };
  });
  const groupsDone = groups.every((group) => isComplete(group.matches));
  const places = Object.fromEntries(groups.map((group) => [group.name, gslPlaces(group.matches)]));
  // Semifinale A1–B2 și B1–A2.
  const knockoutSeeds = groupsDone ? [places.A[0], places.B[1], places.B[0], places.A[1]] : [];
  const knockout = resolveTemplate(SINGLE_ELIMINATION_4, knockoutSeeds, seriesState, {
    state,
    phase: "knockout",
    phaseKey: "knockout",
    roundOffset: 3,
    stage: "playoff",
    label: (label) => label,
  });
  const series = [...groups.flatMap((group) => group.series), ...knockout.series].sort((a, b) => a.round - b.round);
  const diffs = gameDiffs(series, seriesState);
  const groupPlaceOf = (slug: string) => {
    for (const group of groups) {
      const index = places[group.name].indexOf(slug);
      if (index >= 0) return index + 1;
    }
    return undefined;
  };

  const placements: Placement[] = [];
  const add = (slug: string | null, place: number, label: string) => {
    if (slug) placements.push({ slug, place, label, groupPlace: groupPlaceOf(slug), gameDiff: diffs.get(slug) ?? 0 });
  };
  const final = matchByKey(knockout.matches, "final");
  add(final.winnerSlug, 1, "Champion");
  add(final.loserSlug, 2, "Runner-up");
  for (const key of ["sf1", "sf2"]) add(matchByKey(knockout.matches, key).loserSlug, 3, "Semifinals");
  for (const group of groups) {
    add(places[group.name][2], 5, "Group Stage");
    add(places[group.name][3], 7, "Group Stage");
  }
  return finishView(state, {
    series,
    currentPhase: !groupsDone ? "groups" : !isComplete(knockout.matches) ? "knockout" : null,
    groupTables: groups.map((group) => groupTable(group.name, state.groups[group.name], group.matches)),
    swissTable: null,
    placements,
    championSlug: final.winnerSlug,
    runnerUpSlug: final.loserSlug,
    finalSeriesId: final.series?.id ?? null,
  });
}

// ─── MSI ─────────────────────────────────────────────────────────────────────
/** Meciurile din prima rundă a bracket-ului cu 8: perechile de seed-uri (1-8, 4-5, 2-7, 3-6). */
function firstRoundPairs(template: BracketTemplate): [number, number][] {
  return template.matches
    .filter((match) => match.round === 1 && "seed" in match.left && "seed" in match.right)
    .map((match) => [(match.left as { seed: number }).seed, (match.right as { seed: number }).seed]);
}

/**
 * Seed-urile 1–8 ale Bracket Stage: dacă un meci din prima rundă e între echipe din aceeași regiune, se schimbă
 * 7 cu 8, apoi 5 cu 6 (§4.3). Dacă nicio variantă nu scapă de toate, rămâne cea cu cele mai puține.
 */
export function msiBracketSeeds(seeds: string[], regionOfSlug: (slug: string) => InternationalRegion | undefined, template = MSI_BRACKET): string[] {
  const conflicts = (order: string[]) =>
    firstRoundPairs(template).filter(([a, b]) => regionOfSlug(order[a - 1]) === regionOfSlug(order[b - 1])).length;
  const swap = (order: string[], a: number, b: number) => {
    const next = [...order];
    [next[a - 1], next[b - 1]] = [next[b - 1], next[a - 1]];
    return next;
  };
  const candidates = [seeds, swap(seeds, 7, 8), swap(seeds, 5, 6), swap(swap(seeds, 7, 8), 5, 6)];
  let best = candidates[0];
  for (const candidate of candidates) if (conflicts(candidate) < conflicts(best)) best = candidate;
  return best;
}

function resolveMsi(state: InternationalState, seriesState: SeriesState): InternationalView {
  const regionOfSlug = regionOf(state);
  const playIn = resolveTemplate(GSL_4, state.groups["play-in"], seriesState, {
    state,
    phase: "play-in",
    phaseKey: "play-in",
    roundOffset: 0,
    stage: "regular",
    group: "play-in",
    label: (label) => `Play-In · ${label}`,
  });
  const playInDone = isComplete(playIn.matches);
  if (playInDone && !state.draws["bracket-seeds"]) {
    // Seed 7 = câștigătoarea Winners' Match (2-0), seed 8 = câștigătoarea Decider-ului (2-1).
    const seeds = [...state.seeding, matchByKey(playIn.matches, "winners").winnerSlug!, matchByKey(playIn.matches, "decider").winnerSlug!];
    state.draws["bracket-seeds"] = msiBracketSeeds(seeds, regionOfSlug);
  }
  const bracket = resolveTemplate(MSI_BRACKET, state.draws["bracket-seeds"] ?? [], seriesState, {
    state,
    phase: "bracket",
    phaseKey: "bracket",
    roundOffset: 3,
    stage: "playoff",
    label: (label) => label,
  });
  const series = [...playIn.series, ...bracket.series].sort((a, b) => a.round - b.round);
  const diffs = gameDiffs(series, seriesState);

  const placements: Placement[] = [];
  const add = (slug: string | null, place: number, label: string) => {
    if (slug) placements.push({ slug, place, label, gameDiff: diffs.get(slug) ?? 0 });
  };
  const final = matchByKey(bracket.matches, MSI_BRACKET.finalKey);
  add(final.winnerSlug, 1, "Champion");
  for (const match of bracket.matches) {
    if (!match.loserSlug || continuesAfterLoss(MSI_BRACKET, match.template.key)) continue;
    const isFinal = match.template.key === MSI_BRACKET.finalKey;
    add(match.loserSlug, isFinal ? 2 : eliminationPlace(MSI_BRACKET, match.template.key), isFinal ? "Runner-up" : match.template.label);
  }
  // Play-In: învinsa din Decider e a 9-a, cea din Elimination Match a 10-a.
  const bracketTeams = MSI_BRACKET.teams;
  add(matchByKey(playIn.matches, "decider").loserSlug, bracketTeams + 1, "Play-In");
  add(matchByKey(playIn.matches, "elimination").loserSlug, bracketTeams + 2, "Play-In");
  return finishView(state, {
    series,
    currentPhase: !playInDone ? "play-in" : !isComplete(bracket.matches) ? "bracket" : null,
    groupTables: [groupTable("Play-In", state.groups["play-in"], playIn.matches)],
    swissTable: null,
    placements,
    championSlug: final.winnerSlug,
    runnerUpSlug: final.loserSlug,
    finalSeriesId: final.series?.id ?? null,
  });
}

// ─── Worlds: Swiss + knockout ────────────────────────────────────────────────
type SwissRecord = { wins: number; losses: number; opponents: Set<string> };

/** Bo1, sau Bo3 când una dintre echipe poate trece sau ieși (are deja 2 victorii sau 2 înfrângeri). */
export function swissBestOf(left: { wins: number; losses: number }, right: { wins: number; losses: number }): SeriesBestOf {
  const decisive = (record: { wins: number; losses: number }) =>
    record.wins === SWISS_FORMAT.winsToAdvance - 1 || record.losses === SWISS_FORMAT.lossesToExit - 1;
  return decisive(left) || decisive(right) ? SWISS_FORMAT.decisiveBestOf : SWISS_FORMAT.bestOf;
}

const REMATCH_COST = 1000;

function resolveWorlds(state: InternationalState, seriesState: SeriesState): InternationalView {
  const regionOfSlug = regionOf(state);
  const records = new Map<string, SwissRecord>(state.seeding.map((slug) => [slug, { wins: 0, losses: 0, opponents: new Set<string>() }]));
  const seedIndex = (slug: string) => state.seeding.indexOf(slug);
  const sameRegion = (a: string, b: string) => (regionOfSlug(a) === regionOfSlug(b) ? 1 : 0);
  const series: InternationalSeries[] = [];
  let swissDone = false;

  for (let round = 1; round <= SWISS_FORMAT.rounds; round += 1) {
    const drawKey = `swiss-r${round}`;
    const alive = state.seeding.filter((slug) => {
      const record = records.get(slug)!;
      return record.wins < SWISS_FORMAT.winsToAdvance && record.losses < SWISS_FORMAT.lossesToExit;
    });
    if (alive.length === 0) break;
    if (!state.draws[drawKey]) {
      const rng = createRng(drawSeed(state.id, state.year, drawKey));
      let pairs: [string, string][];
      if (round === 1) {
        const half = state.seeding.length / 2;
        pairs = drawBipartite(state.seeding.slice(0, half), state.seeding.slice(half), sameRegion, rng);
      } else {
        const cost = (a: string, b: string) => (records.get(a)!.opponents.has(b) ? REMATCH_COST : 0) + sameRegion(a, b);
        const buckets = new Map<string, string[]>();
        for (const slug of alive) {
          const record = records.get(slug)!;
          const key = `${record.wins}-${record.losses}`;
          buckets.set(key, [...(buckets.get(key) ?? []), slug]);
        }
        pairs = [...buckets.entries()]
          .sort(([a], [b]) => Number(b.split("-")[0]) - Number(a.split("-")[0]) || a.localeCompare(b))
          .flatMap(([, slugs]) => drawPairs(slugs, cost, rng))
          // Echipa cu seed-ul mai bun stă în stânga.
          .map(([a, b]) => (seedIndex(a) <= seedIndex(b) ? [a, b] : [b, a]) as [string, string]);
      }
      state.draws[drawKey] = flatten(pairs);
    }
    const pairs = unflatten(state.draws[drawKey]);
    let roundComplete = true;
    const pending: [InternationalSeries, SeriesResult | undefined][] = [];
    pairs.forEach(([left, right], index) => {
      const leftRecord = records.get(left)!;
      const rightRecord = records.get(right)!;
      const matchKey = `r${round}-m${index + 1}`;
      const definition: InternationalSeries = {
        id: seriesId(state, "swiss", matchKey, left, right),
        region: state.id,
        bestOf: swissBestOf(leftRecord, rightRecord),
        competition: competition(state.id),
        stage: "regular",
        stageLabel: `Swiss Round ${round} · ${leftRecord.wins}-${leftRecord.losses}`,
        leftTeamSlug: left,
        rightTeamSlug: right,
        round,
        leg: 1,
        phase: "swiss",
        matchKey,
      };
      series.push(definition);
      const result = seriesState[definition.id];
      if (!result) roundComplete = false;
      pending.push([definition, result]);
    });
    // Rezultatele se aplică după ce toată runda e construită (recordurile din etichete sunt cele de dinaintea rundei).
    for (const [definition, result] of pending) {
      const left = records.get(definition.leftTeamSlug)!;
      const right = records.get(definition.rightTeamSlug)!;
      left.opponents.add(definition.rightTeamSlug);
      right.opponents.add(definition.leftTeamSlug);
      if (!result) continue;
      const leftWon = result.winnerTeamSlug === definition.leftTeamSlug;
      (leftWon ? left : right).wins += 1;
      (leftWon ? right : left).losses += 1;
    }
    if (!roundComplete) break;
    if (round === SWISS_FORMAT.rounds) swissDone = true;
  }

  const swissTable: SwissRow[] = state.seeding
    .map((slug) => {
      const record = records.get(slug)!;
      const status: SwissRow["status"] =
        record.wins >= SWISS_FORMAT.winsToAdvance ? "advanced" : record.losses >= SWISS_FORMAT.lossesToExit ? "eliminated" : "alive";
      return { slug, wins: record.wins, losses: record.losses, status };
    })
    .sort((a, b) => b.wins - a.wins || a.losses - b.losses || seedIndex(a.slug) - seedIndex(b.slug));

  if (swissDone && !state.draws.knockout) {
    const qualified = swissTable.filter((row) => row.status === "advanced");
    state.draws.knockout = drawKnockout(
      qualified.map((row) => ({ slug: row.slug, losses: row.losses })),
      (a, b) => (records.get(a)!.opponents.has(b) ? REMATCH_COST : 0) + sameRegion(a, b),
      createRng(drawSeed(state.id, state.year, "knockout")),
    );
  }
  const knockout = resolveTemplate(SINGLE_ELIMINATION_8, state.draws.knockout ?? [], seriesState, {
    state,
    phase: "knockout",
    phaseKey: "knockout",
    roundOffset: SWISS_FORMAT.rounds,
    stage: "playoff",
    label: (label) => label,
  });
  series.push(...knockout.series);
  const diffs = gameDiffs(series, seriesState);

  const placements: Placement[] = [];
  const add = (slug: string | null, place: number, label: string) => {
    if (slug) placements.push({ slug, place, label, gameDiff: diffs.get(slug) ?? 0 });
  };
  const final = matchByKey(knockout.matches, "final");
  add(final.winnerSlug, 1, "Champion");
  add(final.loserSlug, 2, "Runner-up");
  for (const key of ["sf1", "sf2"]) add(matchByKey(knockout.matches, key).loserSlug, 3, "Semifinals");
  for (const key of ["qf1", "qf2", "qf3", "qf4"]) add(matchByKey(knockout.matches, key).loserSlug, 5, "Quarterfinals");
  // Swiss: 2-3 → locurile 9–11, 1-3 → 12–14, 0-3 → 15–16.
  for (const row of swissTable) {
    if (row.status === "eliminated") add(row.slug, 9 + (2 - row.wins) * 3, `Swiss Stage (${row.wins}-${row.losses})`);
  }
  return finishView(state, {
    series,
    currentPhase: !swissDone ? "swiss" : !isComplete(knockout.matches) ? "knockout" : null,
    groupTables: [],
    swissTable,
    placements,
    championSlug: final.winnerSlug,
    runnerUpSlug: final.loserSlug,
    finalSeriesId: final.series?.id ?? null,
  });
}

/**
 * Tabloul knockout-ului de la Worlds (pozițiile 1–8 din `SINGLE_ELIMINATION_8`): echipele cu 3-0 pe pozițiile 1 și 5
 * (jumătăți diferite), fiecare cu o echipă cu 3-2; celelalte patru în perechi trase la sorți. Dintre toate variantele
 * se alege una la întâmplare cu cele mai puține meciuri repetate, apoi cu cele mai puține meciuri din aceeași regiune.
 */
export function drawKnockout(qualified: { slug: string; losses: number }[], cost: PairCost, rng: () => number): string[] {
  const unbeaten = qualified.filter((team) => team.losses === 0).map((team) => team.slug);
  const lastChance = qualified.filter((team) => team.losses === SWISS_FORMAT.lossesToExit - 1).map((team) => team.slug);
  let best = Number.POSITIVE_INFINITY;
  let options: string[][] = [];
  const consider = (positions: string[]) => {
    let total = 0;
    for (let index = 0; index < positions.length; index += 2) total += cost(positions[index], positions[index + 1]);
    if (total < best) {
      best = total;
      options = [];
    }
    if (total === best) options.push(positions);
  };
  for (const [topSeed, bottomSeed] of [unbeaten, [...unbeaten].reverse()]) {
    for (const topOpponent of lastChance) {
      for (const bottomOpponent of lastChance) {
        if (bottomOpponent === topOpponent) continue;
        const used = new Set([topSeed, bottomSeed, topOpponent, bottomOpponent]);
        const rest = qualified.map((team) => team.slug).filter((slug) => !used.has(slug));
        // Cele 3 moduri de a împărți 4 echipe în 2 perechi, și cele 2 jumătăți pentru fiecare pereche.
        for (const [a, b, c, d] of [
          [rest[0], rest[1], rest[2], rest[3]],
          [rest[0], rest[2], rest[1], rest[3]],
          [rest[0], rest[3], rest[1], rest[2]],
        ]) {
          consider([topSeed, topOpponent, a, b, bottomSeed, bottomOpponent, c, d]);
          consider([topSeed, topOpponent, c, d, bottomSeed, bottomOpponent, a, b]);
        }
      }
    }
  }
  return pick(options, rng);
}

// ─── Intrarea comună ─────────────────────────────────────────────────────────
function finishView(state: InternationalState, view: Omit<InternationalView, "regionRanking">): InternationalView {
  const regionRanking = view.currentPhase === null ? rankRegions(view.placements, regionOf(state)) : null;
  return { ...view, placements: [...view.placements].sort((a, b) => a.place - b.place), regionRanking };
}

/**
 * Seriile, clasamentele și locurile unui turneu, din starea lui și din `rift-series-state`. Tragerile la sorți noi
 * (o rundă Swiss, tabloul de knockout, seed-urile bracket-ului MSI) se adaugă în `state.draws` din copia întoarsă;
 * `drawsChanged` spune dacă trebuie salvată.
 */
export function resolveInternational(state: InternationalState, seriesState: SeriesState): { state: InternationalState; view: InternationalView; drawsChanged: boolean } {
  const next: InternationalState = { ...state, draws: { ...state.draws } };
  const before = Object.keys(next.draws).length;
  const view = next.id === "first-stand" ? resolveFirstStand(next, seriesState) : next.id === "msi" ? resolveMsi(next, seriesState) : resolveWorlds(next, seriesState);
  return { state: next, view, drawsChanged: Object.keys(next.draws).length !== before };
}

/** Seriile care se pot juca acum (ambele echipe cunoscute, fără rezultat), în ordinea programului. */
export function getPlayableSeries(view: InternationalView, seriesState: SeriesState): InternationalSeries[] {
  return view.series.filter((series) => !seriesState[series.id]);
}
