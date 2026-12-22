// PLAYTEST_2 B2 — diagnosticul după B1: cât valorează OVR-ul și de ce Gen.G draftează slab. Doar măsurătoare: nu
// schimbă nicio constantă și nici codul de simulare. Contrafactualele (fără trait-uri, Team Fit neutru, fără Spirit,
// alt support, draft în oglindă) modifică doar obiectele din memoria acestui proces.
//
//   npx tsx scripts/ovr-diagnostic.ts [--workers 12] [--seeds 3] [--series 100] [--out b2]
//                                     [--parts league,h2h,bo1] [--phase-noise X] [--player-power Y] [--player-skill Z]
//
// --phase-noise / --player-power: simulation.phaseNoiseScale / playerPowerWeight pentru rularea asta (grila din B3).
//
// Părți:
//  1. Ligile: pe fiecare seed, câte un split (single round robin Bo3) în fiecare ligă, cu localStorage-ul acumulat ca în
//     joc (istoric, Spirit, oboseală). Pe fiecare joc: diferența de OVR mediu, câștigătorul, contribuțiile factorilor
//     simulării (outcomeFactors) și 3 contrafactuale pe același draft și aceleași seed-uri: fără trait-uri, Team Fit
//     neutru, fără Spirit. „Flip” = câștigătorul se schimbă.
//  2. Gen.G, BLG, HLE: câte N serii Bo3 contra T1, HLE, BLG, LYON, în variantele a (referința), b (fără trait-uri),
//     c (Gen.G cu un support mediu din LCK în locul lui Duro), d (același draft pentru ambele echipe), e (drafturile
//     schimbate între echipe după draft). Storage gol la fiecare serie.
//  3. Bo1: primele 5 echipe din LCK/LPL contra primelor 5 din LEC/LCS, ambele părți, pe fiecare seed, cu tabelul de la 1.
//
// Rezultatul: scripts/.calibration/ovr-diagnostic-<out>.{md,json}.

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

import { spawn } from "child_process";
import { existsSync, mkdirSync, writeFileSync } from "fs";
import { teams } from "@/app/data/teams";
import { players } from "@/app/data/players";
import { champions } from "@/app/data/champions";
import {
  advanceSeries,
  commitActionToGame,
  completeCurrentGame,
  createInitialSeries,
  getAiChoice,
  getCurrentGame,
  getCurrentStep,
  recordBotFocus,
  resolveFinishedDraftAssignments,
  resolveSeriesResult,
  seriesIsFinished,
  simulateDraftResult,
} from "@/app/draft-engine/draftEngine";
import type { ActiveDraftSeries, DraftGameState, DraftSave } from "@/app/draft-engine/draftTypes";
import { DRAFT_THINKING_CONFIG } from "@/app/draft-engine/draftThinkingConfig";
import { calculateOverall } from "@/app/utils/playerUtils";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import type { Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import type { PlayerTraitId } from "@/app/types/playerTraits";
import { makeSave, playersById, teamsBySlug } from "./draftHarness";

const argv = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : fallback;
};
const WORKERS = Number(arg("workers", "12"));
const SEEDS = Number(arg("seeds", "3"));
const SERIES = Number(arg("series", "100"));
const OUT = arg("out", "b2");
const workerIndex = argv.includes("--worker") ? Number(arg("worker", "0")) : null;
const PARTS = new Set(arg("parts", "league,h2h,bo1").split(","));
const simulationConfig = DRAFT_THINKING_CONFIG.simulation as { phaseNoiseScale: number; playerPowerWeight: number; playerSkillScale: number; phasePlayerEdgeScale: number };
// PLAYTEST_2 B3b: --player-edge = simulation.phasePlayerEdgeScale; --h2h-pairs geng:hle și --variants a,e restrâng H2H.
if (argv.includes("--player-edge")) simulationConfig.phasePlayerEdgeScale = Number(arg("player-edge", "0"));
const H2H_PAIRS = argv.includes("--h2h-pairs") ? new Set(arg("h2h-pairs", "").split(",")) : null;
const VARIANT_FILTER = argv.includes("--variants") ? new Set(arg("variants", "").split(",")) : null;
if (argv.includes("--player-skill")) simulationConfig.playerSkillScale = Number(arg("player-skill", "0.35"));
if (argv.includes("--phase-noise")) simulationConfig.phaseNoiseScale = Number(arg("phase-noise", "1"));
if (argv.includes("--player-power")) simulationConfig.playerPowerWeight = Number(arg("player-power", "0.14"));
const DIR = "scripts/.calibration";
const REGIONS = ["lck", "lpl", "lec", "lcs"] as const;

const baseSave = makeSave();
const regionOf = new Map(teams.map((team) => [team.slug, team.region.toLowerCase()]));
const rosterOf = (save: DraftSave, slug: string) => save.updatedTeamRosters[teamsBySlug.get(slug)?.id ?? slug] ?? {};
const teamOvr = (save: DraftSave, slug: string) => {
  const values = Object.values(rosterOf(save, slug)).map((id) => playersById.get(id ?? "")).filter(Boolean).map((player) => calculateOverall(player!.stats));
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
};
const regionTeams = (region: string) => teams.filter((team) => team.region.toLowerCase() === region).map((team) => team.slug);
const topByOvr = (region: string, count: number) => [...regionTeams(region)].sort((a, b) => teamOvr(baseSave, b) - teamOvr(baseSave, a)).slice(0, count);

// ─── Contrafactualele (doar în memoria procesului) ───────────────────────────
const rostered = new Set(Object.values(baseSave.updatedTeamRosters).flatMap((roster) => Object.values(roster)));
const originalTraits = new Map(players.map((player) => [player.id, player.traits]));
const hidden = (player: Player) => player.advancedProfile.hiddenTraits;
const originalHidden = new Map(players.map((player) => [player.id, { ...hidden(player) }]));
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const rosteredPlayers = players.filter((player) => rostered.has(player.id));
const meanCommunication = mean(rosteredPlayers.map((player) => hidden(player).communication));
const meanLeadership = mean(rosteredPlayers.map((player) => hidden(player).leadership));
/** Team Fit în joc = resursele (hog / weakside / enabler / roaming), shotcalling-ul și comunicarea. */
const TEAM_FIT_TRAITS: PlayerTraitId[] = ["resource_hog", "weakside_ready", "enabler", "roaming_support", "shotcaller", "follower"];

type Ablation = "traits" | "teamFit" | "spirit";
function withAblation<T>(kind: Ablation | null, run: () => T): T {
  const spirit = DRAFT_THINKING_CONFIG.spirit as { phaseEffectScale: number };
  const saved = { spirit: spirit.phaseEffectScale, macro: findMacroScale().get() };
  try {
    if (kind === "traits") for (const player of players) player.traits = [];
    if (kind === "teamFit") {
      for (const player of players) {
        player.traits = (originalTraits.get(player.id) ?? []).filter((trait) => !TEAM_FIT_TRAITS.includes(trait.id));
        Object.assign(hidden(player), { communication: meanCommunication, leadership: meanLeadership });
      }
    }
    if (kind === "spirit") {
      spirit.phaseEffectScale = 0;
      findMacroScale().set(0);
    }
    return run();
  } finally {
    for (const player of players) {
      player.traits = originalTraits.get(player.id) ?? [];
      Object.assign(hidden(player), originalHidden.get(player.id));
    }
    spirit.phaseEffectScale = saved.spirit;
    findMacroScale().set(saved.macro);
  }
}

/** `macroMistakeScale` (Spirit → greșelile de macro), oriunde e în config. */
function findMacroScale() {
  for (const section of Object.values(DRAFT_THINKING_CONFIG) as Record<string, unknown>[]) {
    if (section && typeof section === "object" && "macroMistakeScale" in section) {
      const holder = section as { macroMistakeScale: number };
      return { get: () => holder.macroMistakeScale, set: (value: number) => (holder.macroMistakeScale = value) };
    }
  }
  throw new Error("macroMistakeScale not found in DRAFT_THINKING_CONFIG");
}

// ─── O serie AI cu cârlige pe fiecare joc ────────────────────────────────────
type DraftMode = "normal" | "mirror" | "swap";
type GameRecord = {
  blue: string;
  red: string;
  ovrDiff: number;
  blueWin: boolean;
  totalDiff: number;
  edges: Record<string, number>;
  flips?: Record<Ablation, boolean>;
  draftPowerDiff: number;
  attributeMatchupDiff: number;
};


function transformGame(game: DraftGameState, mode: DraftMode, index: number): DraftGameState {
  if (mode === "normal") return game;
  if (mode === "swap") {
    return {
      ...game,
      picksBlue: game.picksRed, picksRed: game.picksBlue,
      assignmentsBlue: game.assignmentsRed, assignmentsRed: game.assignmentsBlue,
      pickRolesBlue: game.pickRolesRed, pickRolesRed: game.pickRolesBlue,
    };
  }
  // mirror: compoziția uneia dintre părți pentru ambele, alternativ pe jocuri.
  const useBlue = index % 2 === 0;
  const picks = useBlue ? game.picksBlue : game.picksRed;
  const assignments = useBlue ? game.assignmentsBlue : game.assignmentsRed;
  const pickRoles = useBlue ? game.pickRolesBlue : game.pickRolesRed;
  return { ...game, picksBlue: picks, picksRed: picks, assignmentsBlue: assignments, assignmentsRed: assignments, pickRolesBlue: pickRoles, pickRolesRed: pickRoles };
}

function playSeries(
  id: string,
  bestOf: 1 | 3 | 5,
  save: DraftSave,
  options: { mode?: DraftMode; ablations?: boolean; ablation?: Ablation | null; mirrorOffset?: number } = {},
): { series: ActiveDraftSeries; games: GameRecord[] } {
  const mode = options.mode ?? "normal";
  const run = () => {
    let series = createInitialSeries(id, "__none__", { bestOf, competition: { type: "league", id: "lck" }, stage: "regular" } as never);
    const games: GameRecord[] = [];
    while (!seriesIsFinished(series)) {
      let game = getCurrentGame(series);
      if (!game) break;
      for (let step = getCurrentStep(game); step; step = getCurrentStep(game)) {
        const choice = getAiChoice(series, game, step, save);
        if (!choice) break;
        game = commitActionToGame(recordBotFocus(game, series, save, step), choice.championId, step.side, step.action, choice.projectedRole);
      }
      // Rolurile se rezolvă pe draftul real, apoi (d / e) compozițiile se transformă înainte de simulare.
      const resolved = transformGame(resolveFinishedDraftAssignments(game, series, save), mode, games.length + (options.mirrorOffset ?? 0));
      const flips = options.ablations
        ? (Object.fromEntries((["traits", "teamFit", "spirit"] as Ablation[]).map((kind) => [kind, withAblation(kind, () => simulateDraftResult(resolved, series, save).winnerSide)])) as Record<Ablation, string>)
        : null;
      const finishedGame = { ...resolved };
      series = { ...series, games: series.games.map((entry) => (entry.number === finishedGame.number ? finishedGame : entry)) };
      series = completeCurrentGame(series, save);
      const completed = series.games.find((entry) => entry.number === finishedGame.number)!;
      const simulation = completed.simulation!;
      const numeric = (value: unknown, key: string) => Number((value as Record<string, unknown> | undefined)?.[key] ?? 0);
      games.push({
        blue: series.blueTeamSlug,
        red: series.redTeamSlug,
        ovrDiff: teamOvr(save, series.blueTeamSlug) - teamOvr(save, series.redTeamSlug),
        blueWin: simulation.winnerSide === "blue",
        totalDiff: simulation.blueTotal - simulation.redTotal,
        edges: Object.fromEntries((simulation.outcomeFactors ?? []).map((factor) => [factor.key, factor.edgeBlue])),
        ...(flips ? { flips: Object.fromEntries(Object.entries(flips).map(([kind, winner]) => [kind, winner !== simulation.winnerSide])) as Record<Ablation, boolean> } : {}),
        draftPowerDiff: numeric(completed.evaluationBlue, "draftPower") - numeric(completed.evaluationRed, "draftPower"),
        attributeMatchupDiff: numeric(completed.evaluationBlue, "attributeMatchupScore") - numeric(completed.evaluationRed, "attributeMatchupScore"),
      });
      if (seriesIsFinished(series)) break;
      series = advanceSeries(series);
    }
    return { series, games };
  };
  return withAblation(options.ablation ?? null, run);
}

function resetStorage(save: DraftSave) {
  store.clear();
  store.set("rift-draft-save", JSON.stringify(save));
}

// ─── Joburile ────────────────────────────────────────────────────────────────
type Job =
  | { kind: "league"; seed: number; region: string }
  | { kind: "bo1"; seed: number; east: string }
  | { kind: "h2h"; team: string; opponent: string; variant: Variant; from: number; to: number };
type Variant = "a" | "b" | "c" | "d" | "e";
const VARIANTS: Variant[] = ["a", "b", "c", "d", "e"];
const VARIANT_LABEL: Record<Variant, string> = {
  a: "a. referința",
  b: "b. fără trait-uri",
  c: "c. support mediu în loc de Duro",
  d: "d. același draft (oglindă)",
  e: "e. drafturile schimbate",
};
const H2H_TEAMS = ["geng", "blg", "hle"];
const H2H_OPPONENTS = ["t1", "hle", "blg", "lyon"];

function buildJobs(): Job[] {
  const jobs: Job[] = [];
  if (PARTS.has("league")) for (let seed = 0; seed < SEEDS; seed += 1) for (const region of REGIONS) jobs.push({ kind: "league", seed, region });
  const chunk = Math.max(1, Math.ceil(SERIES / 4));
  for (const team of PARTS.has("h2h") ? H2H_TEAMS : []) {
    for (const opponent of H2H_OPPONENTS) {
      if (opponent === team) continue;
      for (const variant of VARIANTS) {
        if (variant === "c" && team !== "geng") continue;
        if (H2H_PAIRS && !H2H_PAIRS.has(`${team}:${opponent}`)) continue;
        if (VARIANT_FILTER && !VARIANT_FILTER.has(variant)) continue;
        for (let from = 0; from < SERIES; from += chunk) jobs.push({ kind: "h2h", team, opponent, variant, from, to: Math.min(SERIES, from + chunk) });
      }
    }
  }
  if (PARTS.has("bo1")) for (let seed = 0; seed < SEEDS; seed += 1) for (const east of [...topByOvr("lck", 5), ...topByOvr("lpl", 5)]) jobs.push({ kind: "bo1", seed, east });
  return jobs;
}

// Support-ul mediu pentru varianta c: din LCK (și agenții liberi cu rolul support), OVR cât mai aproape de Duro,
// pool-ul (campioni A+ pe support) cât mai aproape de mediana suporterilor titulari din LCK.
const supportPool = (player: Player) => champions.filter((champion) => champion.roles.includes("support")).filter((champion) => ["SS", "S", "A"].includes(getChampionGrade(player, champion.id))).length;
const gengRoster = rosterOf(baseSave, "geng") as Record<Role, string>;
const duro = playersById.get(gengRoster.support)!;
const lckSupports = regionTeams("lck").map((slug) => playersById.get((rosterOf(baseSave, slug) as Record<Role, string>).support)).filter((player): player is Player => !!player);
const medianPool = [...lckSupports.map(supportPool)].sort((a, b) => a - b)[Math.floor(lckSupports.length / 2)];
const lckTeamIds = new Set(teams.filter((team) => team.region.toLowerCase() === "lck").map((team) => team.id));
const replacement = players
  .filter((player) => player.role === "support" && player.id !== duro.id && (lckTeamIds.has(player.teamId ?? "") || !rostered.has(player.id)))
  .map((player) => ({ player, score: Math.abs(calculateOverall(player.stats) - calculateOverall(duro.stats)) * 3 + Math.abs(supportPool(player) - medianPool) }))
  .sort((a, b) => a.score - b.score)[0].player;
const gengTeamId = teamsBySlug.get("geng")!.id;
const saveWithReplacement = makeSave({ [gengTeamId]: { support: replacement.id } });

function runJob(job: Job): unknown {
  if (job.kind === "league") {
    resetStorage(baseSave);
    const slugs = regionTeams(job.region);
    const games: GameRecord[] = [];
    const pairs: [string, string][] = [];
    for (let i = 0; i < slugs.length; i += 1) for (let j = i + 1; j < slugs.length; j += 1) pairs.push((i + j + job.seed) % 2 === 0 ? [slugs[i], slugs[j]] : [slugs[j], slugs[i]]);
    for (const [left, right] of pairs) games.push(...playSeries(`ovr${job.seed}-${job.region}-${left}-${right}`, 3, baseSave, { ablations: true }).games);
    return { job, games };
  }
  if (job.kind === "bo1") {
    const games: GameRecord[] = [];
    for (const west of [...topByOvr("lec", 5), ...topByOvr("lcs", 5)]) {
      for (const [left, right] of [[job.east, west], [west, job.east]]) {
        resetStorage(baseSave);
        games.push(...playSeries(`bo1x${job.seed}-${left}-${right}`, 1, baseSave, { ablations: true }).games);
      }
    }
    return { job, games };
  }
  const save = job.variant === "c" ? saveWithReplacement : baseSave;
  const series: { teamWon: boolean; games: GameRecord[]; teamBlueFirst: boolean }[] = [];
  for (let index = job.from; index < job.to; index += 1) {
    resetStorage(save);
    const teamBlue = index % 2 === 0;
    const [left, right] = teamBlue ? [job.team, job.opponent] : [job.opponent, job.team];
    const result = playSeries(`h2h${job.variant}-${index}-${left}-${right}`, 3, save, {
      mode: job.variant === "d" ? "mirror" : job.variant === "e" ? "swap" : "normal",
      ablation: job.variant === "b" ? "traits" : null,
      mirrorOffset: index,
    });
    const outcome = resolveSeriesResult(result.series);
    series.push({ teamWon: outcome?.winnerTeamSlug === job.team, games: result.games, teamBlueFirst: teamBlue });
  }
  return { job, series };
}

// ─── Worker / coordonator ────────────────────────────────────────────────────
if (workerIndex !== null) {
  const jobs = buildJobs();
  const results: unknown[] = [];
  for (let index = workerIndex; index < jobs.length; index += WORKERS) results.push(runJob(jobs[index]));
  process.stdout.write(`\n@@RESULT@@${JSON.stringify(results)}\n`);
} else {
  void main();
}

function runWorker(index: number): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/ovr-diagnostic.ts", "--worker", String(index), "--workers", String(WORKERS), "--seeds", String(SEEDS), "--series", String(SERIES), "--parts", [...PARTS].join(","), "--phase-noise", String(simulationConfig.phaseNoiseScale), "--player-power", String(simulationConfig.playerPowerWeight), "--player-skill", String(simulationConfig.playerSkillScale), "--player-edge", String(simulationConfig.phasePlayerEdgeScale), ...(H2H_PAIRS ? ["--h2h-pairs", [...H2H_PAIRS].join(",")] : []), ...(VARIANT_FILTER ? ["--variants", [...VARIANT_FILTER].join(",")] : [])], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let errors = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (errors += chunk));
    child.on("close", (code) => {
      const line = output.split("\n").find((entry) => entry.startsWith("@@RESULT@@"));
      if (code !== 0 || !line) reject(new Error(`worker ${index} failed (${code}):\n${errors.slice(-3000)}`));
      else resolve(JSON.parse(line.slice("@@RESULT@@".length)));
    });
  });
}

// ─── Raportul ────────────────────────────────────────────────────────────────
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const name = (slug: string) => teamsBySlug.get(slug)?.name ?? slug;
const BUCKETS: [number, number, string][] = [[0, 1, "0–1"], [1, 2, "1–2"], [2, 4, "2–4"], [4, 6, "4–6"], [6, Infinity, "6+"]];

/** Din perspectiva echipei cu OVR mai mare: win rate pe intervale de diferență. */
function ovrTable(games: GameRecord[]): string[] {
  const lines = ["| Δ OVR (favorita) | Jocuri | Win rate favorita | Media Δ total sim | Favorita după totalul sim câștigă |", "|---|---|---|---|---|"];
  for (const [low, high, label] of BUCKETS) {
    const list = games.filter((game) => Math.abs(game.ovrDiff) >= low && Math.abs(game.ovrDiff) < high && game.ovrDiff !== 0);
    const favWins = list.filter((game) => (game.ovrDiff > 0) === game.blueWin).length;
    const totalEdge = mean(list.map((game) => game.totalDiff * Math.sign(game.ovrDiff)));
    const simFavWins = list.filter((game) => game.totalDiff !== 0 && (game.totalDiff > 0) === game.blueWin).length;
    lines.push(`| ${label} | ${list.length} | ${list.length ? pct(favWins / list.length) : "—"} | ${totalEdge.toFixed(3)} | ${list.length ? pct(simFavWins / list.length) : "—"} |`);
  }
  const { beta, se } = logisticFit(games);
  const at = (b: number, diff: number) => 1 / (1 + Math.exp(-b * diff));
  // PLAYTEST_2 B3b: intervalul de încredere 95% (Wald, pe β) pentru +4 OVR.
  const ci = `IÎ 95% ${pct(at(beta - 1.96 * se, 4))}–${pct(at(beta + 1.96 * se, 4))}`;
  lines.push("", `Regresie logistică pe Δ OVR (${games.length} jocuri): β = ${beta.toFixed(3)} → +2 OVR ${pct(at(beta, 2))} · +4 OVR **${pct(at(beta, 4))}** (${ci}) · +6 OVR ${pct(at(beta, 6))} (ținta discuției: +4 → 65–70%).`);
  return lines;
}

/** Regresie logistică pe Δ OVR (un singur coeficient, fără intercept: blue/red e simetric aproape); se = 1/√informația. */
function logisticFit(games: GameRecord[]): { beta: number; se: number } {
  let beta = 0;
  let hessian = 0;
  for (let iteration = 0; iteration < 50; iteration += 1) {
    let gradient = 0;
    hessian = 0;
    for (const game of games) {
      const p = 1 / (1 + Math.exp(-beta * game.ovrDiff));
      gradient += (Number(game.blueWin) - p) * game.ovrDiff;
      hessian += p * (1 - p) * game.ovrDiff * game.ovrDiff;
    }
    if (hessian === 0) break;
    beta += gradient / hessian;
  }
  return { beta, se: hessian ? 1 / Math.sqrt(hessian) : 0 };
}

/** Cât din Δ total explică fiecare factor: cov(edge, total) / var(total) (suma = 100%), plus abaterea standard. */
function factorTable(games: GameRecord[]): string[] {
  const totals = games.map((game) => game.totalDiff);
  const totalMean = mean(totals);
  const variance = mean(totals.map((value) => (value - totalMean) ** 2));
  const keys = [...new Set(games.flatMap((game) => Object.keys(game.edges)))];
  const rows = keys.map((key) => {
    const values = games.map((game) => game.edges[key] ?? 0);
    const valueMean = mean(values);
    const covariance = mean(values.map((value, index) => (value - valueMean) * (totals[index] - totalMean)));
    const sd = Math.sqrt(mean(values.map((value) => (value - valueMean) ** 2)));
    const ovrCorr = correlation(values, games.map((game) => game.ovrDiff));
    return { key, share: variance ? covariance / variance : 0, sd, ovrCorr };
  }).sort((a, b) => b.share - a.share);
  const lines = ["| Factor (outcomeFactors) | Partea din varianța Δ total | Abaterea std. a edge-ului | Corelația cu Δ OVR |", "|---|---|---|---|"];
  for (const row of rows) lines.push(`| ${row.key} | ${pct(row.share)} | ${row.sd.toFixed(3)} | ${row.ovrCorr.toFixed(2)} |`);
  // Norocul: aruncarea finală (sigmoid × 2,2 pe Δ total) + răsturnările.
  const favorite = games.map((game) => 1 / (1 + Math.exp(-Math.abs(game.totalDiff) * 2.2)));
  const upsets = games.filter((game) => game.totalDiff !== 0 && (game.totalDiff > 0) !== game.blueWin).length;
  lines.push("", `Abaterea std. a lui Δ total: ${Math.sqrt(variance).toFixed(3)}. Norocul de la final: echipa cu totalul mai mare are în medie ${pct(mean(favorite))} șanse în aruncarea finală; în ${pct(upsets / games.length)} din jocuri câștigă cealaltă (aruncarea + răsturnările).`);
  const flipped = games.filter((game) => game.flips);
  if (flipped.length) {
    const rate = (kind: Ablation) => pct(flipped.filter((game) => game.flips![kind]).length / flipped.length);
    lines.push("", `Contrafactualele pe același draft și aceleași seed-uri (câștigătorul se schimbă în): fără trait-uri **${rate("traits")}** · Team Fit neutru **${rate("teamFit")}** · fără Spirit (și greșelile de macro) **${rate("spirit")}** din ${flipped.length} jocuri.`);
  }
  return lines;
}

function correlation(a: number[], b: number[]) {
  const ma = mean(a);
  const mb = mean(b);
  const cov = mean(a.map((value, index) => (value - ma) * (b[index] - mb)));
  const sa = Math.sqrt(mean(a.map((value) => (value - ma) ** 2)));
  const sb = Math.sqrt(mean(b.map((value) => (value - mb) ** 2)));
  return sa && sb ? cov / (sa * sb) : 0;
}

type JobResult =
  | { job: Extract<Job, { kind: "league" }>; games: GameRecord[] }
  | { job: Extract<Job, { kind: "bo1" }>; games: GameRecord[] }
  | { job: Extract<Job, { kind: "h2h" }>; series: { teamWon: boolean; games: GameRecord[]; teamBlueFirst: boolean }[] };

async function main() {
  const started = Date.now();
  const jobs = buildJobs();
  console.log(`ovr-diagnostic: ${jobs.length} jobs, ${WORKERS} workers, ${SEEDS} seeds, ${SERIES} series per H2H variant`);
  const results = (await Promise.all(Array.from({ length: WORKERS }, (_, index) => runWorker(index)))).flat() as JobResult[];
  const minutes = ((Date.now() - started) / 60000).toFixed(1);

  const lines: string[] = [`# Diagnosticul OVR / Gen.G (PLAYTEST_2 B2)`, "", `phaseNoiseScale ${simulationConfig.phaseNoiseScale} · playerPowerWeight ${simulationConfig.playerPowerWeight} · playerSkillScale ${simulationConfig.playerSkillScale} · phasePlayerEdgeScale ${simulationConfig.phasePlayerEdgeScale}`, ""];
  lines.push(`\`npx tsx scripts/ovr-diagnostic.ts --seeds ${SEEDS} --series ${SERIES}\` · ${minutes} min · fără nicio schimbare în simulare (contrafactualele modifică doar memoria scriptului).`, "");

  // 1. Ligile.
  const leagueGames = results.filter((result): result is Extract<JobResult, { job: { kind: "league" } }> => result.job.kind === "league").flatMap((result) => result.games);
  lines.push(`## 1. Cât valorează OVR-ul: toate jocurile din ligi (${SEEDS} seed-uri × 1 split, ${leagueGames.length} jocuri)`, "");
  lines.push(...ovrTable(leagueGames), "", "### Ce explică rezultatul", "", ...factorTable(leagueGames), "");
  for (let seed = 0; seed < SEEDS; seed += 1) {
    const list = results.filter((result) => result.job.kind === "league" && result.job.seed === seed).flatMap((result) => (result as { games: GameRecord[] }).games);
    const fav = list.filter((game) => Math.abs(game.ovrDiff) >= 4);
    const seedFit = list.length ? logisticFit(list).beta : 0;
    lines.push(`- seed ${seed}: ${list.length} jocuri; logistic +4 OVR ${pct(1 / (1 + Math.exp(-seedFit * 4)))}; la Δ OVR ≥ 4 favorita câștigă ${fav.length ? pct(fav.filter((game) => (game.ovrDiff > 0) === game.blueWin).length / fav.length) : "—"} (${fav.length})`);
  }

  // 2. H2H pe variante.
  if (PARTS.has("h2h")) lines.push("", `## 2. De ce draftează Gen.G slab: ${SERIES} serii Bo3 pe pereche și variantă (părțile alternate, storage gol)`, "");
  if (PARTS.has("h2h")) lines.push(`Varianta c: Duro (${calculateOverall(duro.stats)} OVR, ${supportPool(duro)} campioni A+ pe support) → **${replacement.name}** (${calculateOverall(replacement.stats)} OVR, ${supportPool(replacement)} A+; mediana suporterilor LCK: ${medianPool}).`, "");
  if (PARTS.has("h2h")) lines.push("Coloanele: win rate-ul seriilor echipei; media pe joc, din perspectiva echipei, a Δ `draftPower`, Δ `attributeMatchupScore`, a edge-ului „players” și a Δ totalului din simulare.", "");
  const h2h = results.filter((result): result is Extract<JobResult, { job: { kind: "h2h" } }> => result.job.kind === "h2h");
  for (const team of PARTS.has("h2h") ? H2H_TEAMS : []) {
    lines.push(`### ${name(team)} (OVR ${teamOvr(baseSave, team).toFixed(1)})`, "", "| Adversar | Variantă | Serii câștigate | Δ draftPower | Δ attributeMatchup | players edge | Δ total |", "|---|---|---|---|---|---|---|");
    for (const opponent of H2H_OPPONENTS) {
      if (opponent === team) continue;
      for (const variant of VARIANTS) {
        const chunks = h2h.filter((result) => result.job.team === team && result.job.opponent === opponent && result.job.variant === variant);
        if (!chunks.length) continue;
        const series = chunks.flatMap((chunk) => chunk.series);
        const perspective = series.flatMap((entry) => entry.games.map((game) => ({ game, sign: game.blue === team ? 1 : -1 })));
        const avg = (pick: (game: GameRecord) => number) => mean(perspective.map(({ game, sign }) => pick(game) * sign)).toFixed(2);
        lines.push(`| ${name(opponent)} (${teamOvr(baseSave, opponent).toFixed(1)}) | ${VARIANT_LABEL[variant]} | ${pct(series.filter((entry) => entry.teamWon).length / series.length)} | ${avg((game) => game.draftPowerDiff)} | ${avg((game) => game.attributeMatchupDiff)} | ${avg((game) => game.edges.players ?? 0)} | ${avg((game) => game.totalDiff)} |`);
      }
    }
    lines.push("");
  }

  // 3. Bo1 Est contra Vest.
  const bo1Games = results.filter((result): result is Extract<JobResult, { job: { kind: "bo1" } }> => result.job.kind === "bo1").flatMap((result) => result.games);
  const eastSide = (slug: string) => ["lck", "lpl"].includes(regionOf.get(slug) ?? "");
  const eastWins = bo1Games.filter((game) => eastSide(game.blueWin ? game.blue : game.red)).length;
  if (bo1Games.length) lines.push(`## 3. Bo1: top 5 LCK/LPL contra top 5 LEC/LCS (${bo1Games.length} jocuri, ${SEEDS} seed-uri, ambele părți)`, "", `LCK/LPL câștigă ${pct(eastWins / bo1Games.length)} din jocuri.`, "");
  if (bo1Games.length) lines.push(...ovrTable(bo1Games), "", ...factorTable(bo1Games), "");

  if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });
  writeFileSync(`${DIR}/ovr-diagnostic-${OUT}.md`, lines.join("\n"));
  writeFileSync(`${DIR}/ovr-diagnostic-${OUT}.json`, JSON.stringify({ replacement: replacement.id, results }));
  console.log(lines.join("\n"));
  console.log(`\nwritten ${DIR}/ovr-diagnostic-${OUT}.md`);
}
