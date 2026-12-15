// SPIRIT_VOLATILITY §8 — calibrarea Spirit-ului: ani întregi cu o echipă controlată (Spirit activ), în formatul real
// (3 split-uri, playoff, First Stand / MSI / Worlds), cu localStorage emulat ca în multi-split-hash.
//
//   npx tsx scripts/spirit-calibration.ts --team geng --years 20 [--tag s0] [--json out.json]
//
// - Seriile echipei controlate: simularea reală (draft AI pentru ambele echipe, prin simulateAiVsAiSeries), cu
//   save.controlledTeamSlug = echipa, deci Spirit-ul intră în rezultat și se actualizează după fiecare serie, ca în joc.
// - Celelalte serii (ale ligilor și ale turneelor) contează doar pentru clasamente și calificări: un rezultat aproximativ,
//   determinist, din OVR-ul mediu al rosterelor (fără draft), ca să încapă 20 de ani × 3 scenarii.
//
// Raportul: timpul în fiecare stare (pe eșantioane: cei 5 jucători după fiecare serie), slump-urile pe an, motivele,
// oboseala medie pe split, win rate-ul echipei controlate.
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

import { createHash } from "crypto";
import { writeFileSync } from "fs";
import { teams } from "@/app/data/teams";
import { players } from "@/app/data/players";
import { getLeagueFormat } from "@/app/data/leagueFormats";
import { INTERNATIONAL_REGIONS } from "@/app/data/internationalFormats";
import { buildRoundRobinSchedule, buildStandings, getCurrentPlayoffRound, getSeriesMeta, resolveBracket, type SeriesDefinition, type SeriesState } from "@/app/utils/leagueBracket";
import { getPlayableSeries, resolveInternational } from "@/app/utils/internationalBracket";
import {
  buildInternationalResult,
  createInternationalRecord,
  getInternationalAfterSplit,
  readAllPlacings,
  writeInternationalRecord,
} from "@/app/utils/internationalStorage";
import { getCurrentSplitInfo, incrementSplit } from "@/app/utils/splitHistoryStorage";
import { createInitialSeries } from "@/app/draft-engine/draftEngine";
import { simulateAiVsAiSeries } from "@/app/draft-engine/aiSeriesSimulator";
import { onSpiritSplitTransition, readSpiritLoad, readSpiritStore, setSpiritStoreOverride } from "@/app/draft-engine/playerSpiritStorage";
import { SPIRIT_LABELS, type SpiritLabel } from "@/app/types/spirit";
import { calculateOverall } from "@/app/utils/playerUtils";
import type { Role } from "@/app/types/champion";
import { DRAFT_THINKING_CONFIG } from "@/app/draft-engine/draftThinkingConfig";
import { makeSave, parseArgs } from "./draftHarness";

const { named } = parseArgs(process.argv.slice(2));
const teamSlug = named.team ?? "geng";
const years = Number(named.years ?? 20);
const tag = named.tag ?? "";
const team = teams.find((entry) => entry.slug === teamSlug);
if (!team) throw new Error(`unknown team ${teamSlug}`);

// --set "slump.baseChance=0.006,fatigue.high=24": valori de încercat în DRAFT_THINKING_CONFIG.spirit (doar în rularea asta).
for (const assignment of (named.set ?? "").split(",").filter(Boolean)) {
  const [path, raw] = assignment.split("=");
  const keys = path.split(".");
  let target = DRAFT_THINKING_CONFIG.spirit as unknown as Record<string, unknown>;
  for (const key of keys.slice(0, -1)) target = target[key] as Record<string, unknown>;
  if (typeof target?.[keys[keys.length - 1]] !== "number") throw new Error(`--set: spirit.${path} is not a number`);
  target[keys[keys.length - 1]] = Number(raw);
}
const region = team.region.toLowerCase();

const base = makeSave();
const roster = base.updatedTeamRosters[team.id] as Record<Role, string>;
const save = { ...base, region, controlledTeamSlug: teamSlug, roster };
// --neutral: Spirit-ul tuturor stă la 65 (fără efect pe notă, ca la echipele AI): win rate-ul de referință al echipei.
const neutral = named.neutral === "true";
// Store nou înainte de fiecare serie: applySpiritDeltas modifică obiectul citit, deci un override fix nu ar rămâne neutru.
const resetNeutral = () =>
  setSpiritStoreOverride({ version: 1, spirits: {}, history: [], streaks: {}, leadershipCycleCounter: 0, load: {}, status: {}, pendingSlump: null, lastUpdatedAt: 0 });
if (neutral) resetNeutral();
store.set("rift-draft-save", JSON.stringify(save));
const rosterIds = Object.values(roster);

// ─── Rezultatul aproximativ (seriile fără echipa controlată) ────────────────
const playersById = new Map(players.map((player) => [player.id, player]));
const strength = new Map(
  teams.map((entry) => {
    const ids = Object.values(base.updatedTeamRosters[entry.id] ?? {}).filter(Boolean);
    const ovrs = ids.map((id) => playersById.get(id)).filter(Boolean).map((player) => calculateOverall(player!.stats));
    return [entry.slug, ovrs.length ? ovrs.reduce((sum, value) => sum + value, 0) / ovrs.length : 70];
  }),
);
function seededRandom(key: string) {
  let counter = 0;
  return () => {
    const digest = createHash("sha1").update(`${key}:${counter++}`).digest();
    return digest.readUInt32BE(0) / 2 ** 32;
  };
}
function proxyResult(definition: SeriesDefinition) {
  const random = seededRandom(`${tag}:${definition.id}`);
  const diff = (strength.get(definition.leftTeamSlug) ?? 70) - (strength.get(definition.rightTeamSlug) ?? 70);
  const pLeft = 1 / (1 + Math.exp(-diff / 2.5));
  const toWin = Math.ceil(definition.bestOf / 2);
  let left = 0;
  let right = 0;
  while (left < toWin && right < toWin) {
    if (random() < pLeft) left += 1;
    else right += 1;
  }
  return { winnerTeamSlug: left > right ? definition.leftTeamSlug : definition.rightTeamSlug, leftWins: left, rightWins: right, completedAt: 0, resolution: "simulated" as const };
}

// ─── Metrici ────────────────────────────────────────────────────────────────
const LABELS: SpiritLabel[] = SPIRIT_LABELS.map((entry) => entry.label);
const labelOf = (value: number) => SPIRIT_LABELS.find((entry) => value >= entry.min && value <= entry.max)?.label ?? "Stable";
const stateSamples: Record<string, number> = Object.fromEntries(LABELS.map((label) => [label, 0]));
let samples = 0;
const reasons: Record<string, number> = {};
let controlledSeries = 0;
let seriesWins = 0;
let gamesPlayed = 0;
let gamesWon = 0;
let slumps = 0;
const yearlyMotivatedAll: number[] = [];
let yearMotivated: Record<string, boolean> = {};
let yearSampled: Record<string, boolean> = {};
const fatigueBySplit: number[] = [];
const loadSamples: number[] = [];

// Evenimentele noi = cele de după ultimul eveniment văzut (istoricul e plafonat și id-urile seriilor se repetă între
// split-uri, deci un filtru pe seriesId ar număra și evenimente vechi).
let lastSeen: string | null = null;
function newEvents(history: ReturnType<typeof readSpiritStore>["history"]) {
  const keys = history.map((event) => JSON.stringify(event));
  const index = lastSeen === null ? -1 : keys.lastIndexOf(lastSeen);
  lastSeen = keys.length ? keys[keys.length - 1] : lastSeen;
  return history.slice(index + 1);
}

function sampleAfterSeries() {
  const spirit = readSpiritStore();
  for (const id of rosterIds) {
    const value = spirit.spirits[id] ?? 65;
    const label = labelOf(value);
    stateSamples[label] += 1;
    if (label !== "Motivated") yearMotivated[id] = false;
    yearSampled[id] = true;
  }
  samples += rosterIds.length;
  for (const event of newEvents(spirit.history)) {
    reasons[event.reason] = (reasons[event.reason] ?? 0) + 1;
    if (event.reason === ("mental_slump" as string)) slumps += 1;
  }
}

function playControlled(definition: SeriesDefinition, state: SeriesState) {
  if (neutral) resetNeutral();
  const { result } = simulateAiVsAiSeries(createInitialSeries(definition.id, "__none__", getSeriesMeta(definition)), save);
  if (!result) throw new Error(`series ${definition.id} has no result`);
  state[definition.id] = { ...result, completedAt: 0, resolution: "simulated" };
  controlledSeries += 1;
  const left = definition.leftTeamSlug === teamSlug;
  const own = left ? result.leftWins : result.rightWins;
  const other = left ? result.rightWins : result.leftWins;
  gamesPlayed += own + other;
  gamesWon += own;
  if (result.winnerTeamSlug === teamSlug) seriesWins += 1;
  sampleAfterSeries();
}

function play(definition: SeriesDefinition, state: SeriesState) {
  if (definition.leftTeamSlug === teamSlug || definition.rightTeamSlug === teamSlug) playControlled(definition, state);
  else state[definition.id] = proxyResult(definition);
  store.set("rift-series-state", JSON.stringify(state));
}

function playLeague(leagueRegion: string, state: SeriesState) {
  const format = getLeagueFormat(leagueRegion, "current");
  const schedule = buildRoundRobinSchedule(leagueRegion, format.regularSeason.legs);
  for (const series of schedule) play(series, state);
  const seeds = buildStandings(leagueRegion, schedule, state, "current").slice(0, format.bracket.teams).map((row) => row.team.slug);
  for (let guard = 0; guard < 30; guard += 1) {
    const matches = resolveBracket(leagueRegion, format, seeds, state);
    const round = getCurrentPlayoffRound(format, matches);
    if (round === null) break;
    for (const match of matches) if (match.template.round === round && match.series && !match.result) play(match.series, state);
  }
}

function playInternational(state: SeriesState) {
  const info = getCurrentSplitInfo();
  const { id, year } = getInternationalAfterSplit(info);
  const placings = readAllPlacings(state, region, "current");
  if (!placings) throw new Error("leagues not finished");
  const record = createInternationalRecord(id, year, placings);
  writeInternationalRecord(record);
  if (!record.state.teams.some((entry) => entry.slug === teamSlug)) {
    // Echipa nu s-a calificat: turneul nu-i atinge Spirit-ul; rezultatul lui (pentru Worlds) rămâne pe fallback.
    return false;
  }
  for (let guard = 0; guard < 200; guard += 1) {
    const resolved = resolveInternational(record.state, state);
    record.state = resolved.state;
    const playable = getPlayableSeries(resolved.view, state);
    if (!playable.length) {
      record.result = buildInternationalResult(resolved.view);
      writeInternationalRecord(record);
      return true;
    }
    for (const series of playable) play(series, state);
  }
  throw new Error(`${id} ${year} did not finish`);
}

const started = Date.now();
let internationalsPlayed = 0;
for (let yearIndex = 0; yearIndex < years; yearIndex += 1) {
  yearMotivated = Object.fromEntries(rosterIds.map((id) => [id, true]));
  yearSampled = {};
  for (let splitIndex = 0; splitIndex < 3; splitIndex += 1) {
    const state: SeriesState = {};
    store.set("rift-series-state", "{}");
    for (const leagueRegion of INTERNATIONAL_REGIONS) playLeague(leagueRegion, state);
    if (playInternational(state)) internationalsPlayed += 1;
    fatigueBySplit.push(rosterIds.reduce((sum, id) => sum + readSpiritLoad(id), 0) / rosterIds.length);
    for (const id of rosterIds) loadSamples.push(readSpiritLoad(id));
    incrementSplit();
    onSpiritSplitTransition(getCurrentSplitInfo());
  }
  yearlyMotivatedAll.push(rosterIds.filter((id) => yearSampled[id] && yearMotivated[id]).length);
  process.stderr.write(`year ${yearIndex + 1}/${years} · ${((Date.now() - started) / 1000).toFixed(0)}s\n`);
}

// ─── Raportul ───────────────────────────────────────────────────────────────
const pct = (value: number, total: number) => (total ? (100 * value) / total : 0);
const report = {
  team: teamSlug,
  years,
  tag,
  controlledSeries,
  internationalsPlayed,
  seriesWinRate: pct(seriesWins, controlledSeries),
  gameWinRate: pct(gamesWon, gamesPlayed),
  states: Object.fromEntries(LABELS.map((label) => [label, pct(stateSamples[label], samples)])),
  slumpsPerYear: slumps / years,
  motivatedAllYearPerYear: yearlyMotivatedAll.reduce((sum, value) => sum + value, 0) / years,
  motivatedAllYearMax: Math.max(...yearlyMotivatedAll),
  reasonsPer100Series: Object.fromEntries(
    Object.entries(reasons)
      .sort((a, b) => b[1] - a[1])
      .map(([reason, count]) => [reason, Math.round((1000 * count) / Math.max(1, controlledSeries)) / 10]),
  ),
  fatigueBySplit: fatigueBySplit.length ? fatigueBySplit.map((value) => Math.round(value * 10) / 10) : null,
  // Oboseala fiecărui jucător la sfârșit de split (înainte de înjumătățire): pragurile Medium / High (p50 / p85).
  loadAtSplitEnd: (() => {
    const sorted = [...loadSamples].sort((a, b) => a - b);
    const at = (f: number) => sorted[Math.floor(f * (sorted.length - 1))] ?? 0;
    return { p50: at(0.5), p85: at(0.85), max: at(1) };
  })(),
  // Ținta din decizie: pool_pressure sub ~15% din seriile jucătorilor.
  poolPressurePct: pct(reasons.pool_pressure ?? 0, controlledSeries * rosterIds.length),
  neutral,
  loadSamples: loadSamples.map((value) => Math.round(value * 100) / 100),
};

console.log(`# Spirit calibration: ${team.name} (${teamSlug}), ${years} years${tag ? `, tag ${tag}` : ""}${named.set ? `, set ${named.set}` : ""}${neutral ? ", neutral Spirit (reference)" : ""}\n`);
console.log(`Controlled series: ${controlledSeries} (internationals played: ${internationalsPlayed}/${years * 3})`);
console.log(`Win rate: series ${report.seriesWinRate.toFixed(1)}%, games ${report.gameWinRate.toFixed(1)}%\n`);
console.log("| State | Time |\n|---|---|");
for (const label of LABELS) console.log(`| ${label} | ${report.states[label].toFixed(1)}% |`);
console.log(`\nSlumps per year (roster): ${report.slumpsPerYear.toFixed(2)}`);
console.log(`Players Motivated all year: ${report.motivatedAllYearPerYear.toFixed(2)} of 5 per year (max ${report.motivatedAllYearMax})`);
console.log("\n| Reason | Per 100 series |\n|---|---|");
for (const [reason, value] of Object.entries(report.reasonsPer100Series)) console.log(`| ${reason} | ${value} |`);
console.log(`\npool_pressure: ${report.poolPressurePct.toFixed(1)}% of player-series`);
console.log(`Load at the end of each split (per player): p50 ${report.loadAtSplitEnd.p50.toFixed(1)}, p85 ${report.loadAtSplitEnd.p85.toFixed(1)}, max ${report.loadAtSplitEnd.max.toFixed(1)}`);
if (report.fatigueBySplit) {
  const average = report.fatigueBySplit.reduce((sum, value) => sum + value, 0) / report.fatigueBySplit.length;
  console.log(`\nFatigue at the end of each split: average ${average.toFixed(1)}, max ${Math.max(...report.fatigueBySplit)}`);
}
if (named.json) writeFileSync(named.json, JSON.stringify(report, null, 2));
