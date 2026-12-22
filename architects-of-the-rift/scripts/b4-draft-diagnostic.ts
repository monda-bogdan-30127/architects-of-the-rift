// PLAYTEST_2 B4 — de ce dă draftul AI compoziții mai slabe pentru Gen.G și mai bune pentru HLE, cât de mari sunt
// efectele de trait pe echipă și de ce Chovy iese pe faze sub Ruler. Doar măsurătoare: nu schimbă cod sau constante.
//
//   npx tsx scripts/b4-draft-diagnostic.ts [--workers 12] [--drafts 100] [--seeds 3] [--out b4] [--parts drafts,traits,players]
//                                          [--comfort-scale X] [--identity-from geng:hle] [--roster-swap geng:hle:mid,adc]
//
// Părți:
//  1. drafts: primele 5 echipe după OVR din LCK și LPL; câte N drafturi Bo1 fiecare (adversarii: celelalte 9 echipe, pe
//     rând, părțile alternate, storage gol). Observatorul de decizii (setDraftDecisionObserver) dă candidații scorați la
//     fiecare pick al echipei. Pe joc: draftPower și attributeMatchupScore (ale echipei și diferența), victoria. Pe pick:
//     gradul de mastery al jucătorului care îl joacă (rolul final), off-meta (aceeași regulă ca getOffMetaPenalty:
//     prezență < 18% sau < 7 pick-uri pe rol), rolul și ordinea, bucket-urile alegerii. „Comfort în locul unui pick mai
//     bun”: există un candidat cu scorul fără comfort (totalScore − comfort × pondere) mai mare decât al alegerii, iar
//     alegerea câștigă doar prin comfort; diferența de scor fără comfort se raportează.
//  2. traits: câte un split (single round robin Bo3, storage acumulat) în fiecare ligă, pe S seed-uri. Pe fiecare joc și
//     echipă, efectul trait-urilor pe fază recalculat pe componente ca getTeamTraitPhaseEffects (matchSimulator):
//     pregătirea de echipă (needs_setup), seria (series_adapter / fast_starter), signature, greed / resource_hog.
//  3. players: puterea pe fază din statistici față de OVR, pe rol, și Chovy / Ruler cu ponderile ambelor roluri.
//
// Rezultatul: scripts/.calibration/b4-draft-diagnostic-<out>.{md,json}.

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
import { champions } from "@/app/data/champions";
import { getBaselinePlayers } from "@/app/data/players";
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
  seriesIsFinished,
} from "@/app/draft-engine/draftEngine";
import { setDraftDecisionObserver, type DraftDecisionObservation } from "@/app/draft-engine/draftDecision";
import type { DraftCandidateBreakdown, DraftGameState, DraftSave, Side } from "@/app/draft-engine/draftTypes";
import { ROLE_ORDER } from "@/app/draft-engine/draftTypes";
import { DRAFT_THINKING_CONFIG } from "@/app/draft-engine/draftThinkingConfig";
import { getChampionStatsForRole } from "@/app/draft-engine/championRoleStatsSystem";
import { getSeriesRatingEffect, getSetupRatingEffect, teamSetupFor } from "@/app/draft-engine/traitEffects";
import { applyMasteryToFit } from "@/app/draft-engine/championMasteryDraftSystem";
import { playerChampionDraftFit } from "@/app/draft-engine/matchSimulationUtils";
import { getPlayerPersonalityModifiers } from "@/app/draft-engine/personalitySystem";
import { getChampionRoleProfile } from "@/app/draft-engine/championProfileSystem";
import { derivePlayerPhaseProfile } from "@/app/draft-engine/playerProfileSystem";
import { getActiveTrait } from "@/app/utils/playerTraitUtils";
import { calculateOverall } from "@/app/utils/playerUtils";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import type { Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import { makeSave, playersById, teamsBySlug } from "./draftHarness";

const argv = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : fallback;
};
const WORKERS = Number(arg("workers", "12"));
const DRAFTS = Number(arg("drafts", "100"));
const SEEDS = Number(arg("seeds", "3"));
const OUT = arg("out", "b4");
const PARTS = new Set(arg("parts", "drafts,traits,players").split(","));
const workerIndex = argv.includes("--worker") ? Number(arg("worker", "0")) : null;
// --comfort-scale X: contrafactual doar în memoria procesului: ponderea bucket-ului comfort × X la toate pick-urile.
const COMFORT_SCALE = Number(arg("comfort-scale", "1"));
if (COMFORT_SCALE !== 1) {
  for (const weights of Object.values(DRAFT_THINKING_CONFIG.phases.pick) as { comfort: number }[]) weights.comfort *= COMFORT_SCALE;
}
// --identity-from geng:hle: contrafactual doar în memorie: prima echipă primește identitatea de draft (stilul) a celeilalte.
const IDENTITY_FROM = argv.includes("--identity-from") ? arg("identity-from", "") : "";
if (IDENTITY_FROM) {
  const [target, source] = IDENTITY_FROM.split(":");
  const targetTeam = teams.find((team) => team.slug === target);
  const sourceTeam = teams.find((team) => team.slug === source);
  if (targetTeam && sourceTeam) (targetTeam as { identity?: unknown }).identity = sourceTeam.identity;
}
const DIR = "scripts/.calibration";
const REGIONS = ["lck", "lpl", "lec", "lcs"] as const;
const PHASES = ["early", "mid", "late"] as const;

const baseSave = makeSave();
// --roster-swap geng:hle:mid,adc: contrafactual doar în memorie: pe rolurile date, prima echipă primește jucătorii celeilalte.
const ROSTER_SWAP = argv.includes("--roster-swap") ? arg("roster-swap", "") : "";
if (ROSTER_SWAP) {
  const [target, source, roleList] = ROSTER_SWAP.split(":");
  const targetId = teamsBySlug.get(target)?.id ?? target;
  const sourceId = teamsBySlug.get(source)?.id ?? source;
  const targetRoster = { ...(baseSave.updatedTeamRosters[targetId] ?? {}) } as Record<string, string>;
  const sourceRoster = (baseSave.updatedTeamRosters[sourceId] ?? {}) as Record<string, string>;
  for (const role of roleList === "all" ? ["top", "jungle", "mid", "adc", "support"] : roleList.split(",")) targetRoster[role] = sourceRoster[role];
  baseSave.updatedTeamRosters[targetId] = targetRoster as never;
}
const rosterOf = (save: DraftSave, slug: string) => (save.updatedTeamRosters[teamsBySlug.get(slug)?.id ?? slug] ?? {}) as Partial<Record<Role, string>>;
const teamOvr = (slug: string) => {
  const values = Object.values(rosterOf(baseSave, slug)).map((id) => playersById.get(id ?? "")).filter(Boolean).map((player) => calculateOverall(player!.stats));
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
};
const regionOf = new Map(teams.map((team) => [team.slug, team.region.toLowerCase()]));
const regionTeams = (region: string) => teams.filter((team) => team.region.toLowerCase() === region).map((team) => team.slug);
const topByOvr = (region: string, count: number) => [...regionTeams(region)].sort((a, b) => teamOvr(b) - teamOvr(a)).slice(0, count);
const name = (slug: string) => teamsBySlug.get(slug)?.name ?? slug;
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const f2 = (value: number) => value.toFixed(2);
const TOP = [...topByOvr("lck", 5), ...topByOvr("lpl", 5)];
const GRADE_RANK: Record<string, number> = { SS: 6, S: 5, A: 4, B: 3, C: 2, D: 1, F: 0 };

function resetStorage() {
  store.clear();
  store.set("rift-draft-save", JSON.stringify(baseSave));
}

/** Aceeași regulă ca getOffMetaPenalty (draftAI): prezență < 18% din 80 sau < 7 pick-uri pe rol. */
function isOffMeta(championId: string, role: Role) {
  const champion = champions.find((entry) => entry.id === championId);
  if (!champion) return false;
  const stats = getChampionStatsForRole(champion, role);
  const presence = Math.max(stats.presence ?? 0, stats.picks + stats.bans);
  return presence <= 0 || presence / 80 < 0.18 || (stats.picks ?? 0) < 7;
}

// ─── 1. Drafturile ──────────────────────────────────────────────────────────
type PickRecord = {
  championId: string;
  role: Role | null;
  grade: string;
  offMeta: boolean;
  pickIndex: number;
  choiceRank: number;
  comfortPart: number;
  powerPart: number;
  comfortOverBetter: number | null;
};
type DraftRecord = { team: string; opponent: string; side: Side; win: boolean; draftPower: number; draftPowerDiff: number; attribute: number; attributeDiff: number; picks: PickRecord[] };

function bucketPart(candidate: DraftCandidateBreakdown, bucket: "comfort" | "power") {
  return (candidate.buckets?.[bucket] ?? 0) * (candidate.bucketWeights?.[bucket] ?? 0);
}

function runDraft(team: string, index: number): DraftRecord {
  const others = TOP.filter((slug) => slug !== team);
  const opponent = others[index % others.length];
  const teamBlue = index % 2 === 0;
  const [blue, red] = teamBlue ? [team, opponent] : [opponent, team];
  const side: Side = teamBlue ? "blue" : "red";
  resetStorage();
  let series = createInitialSeries(`b4d${team}${index}-${blue}-${red}`, "__none__", { bestOf: 1, competition: { type: "league", id: regionOf.get(team) ?? "lck" }, stage: "regular" } as never);
  const decisions: { championId: string; ranked: DraftCandidateBreakdown[]; chosen: DraftCandidateBreakdown }[] = [];
  setDraftDecisionObserver((observation: DraftDecisionObservation) => {
    if (observation.step.action !== "pick" || observation.step.side !== side || !observation.chosen) return;
    decisions.push({ championId: observation.chosen.championId, ranked: observation.ranked, chosen: observation.chosen });
  });
  let game = getCurrentGame(series)!;
  for (let step = getCurrentStep(game); step; step = getCurrentStep(game)) {
    const choice = getAiChoice(series, game, step, baseSave);
    if (!choice) break;
    game = commitActionToGame(recordBotFocus(game, series, baseSave, step), choice.championId, step.side, step.action, choice.projectedRole);
  }
  setDraftDecisionObserver(null);
  const resolved: DraftGameState = resolveFinishedDraftAssignments(game, series, baseSave);
  series = { ...series, games: series.games.map((entry) => (entry.number === resolved.number ? resolved : entry)) };
  series = completeCurrentGame(series, baseSave);
  const completed = series.games.find((entry) => entry.number === resolved.number)!;
  const assignments = (side === "blue" ? completed.assignmentsBlue : completed.assignmentsRed) as Partial<Record<Role, string>>;
  const roleOfChampion = new Map(Object.entries(assignments).map(([role, championId]) => [championId, role as Role]));
  const roster = rosterOf(baseSave, team);
  const numeric = (value: unknown, key: string) => Number((value as Record<string, unknown> | undefined)?.[key] ?? 0);
  const own = side === "blue" ? completed.evaluationBlue : completed.evaluationRed;
  const enemy = side === "blue" ? completed.evaluationRed : completed.evaluationBlue;
  const picks: PickRecord[] = decisions.map((decision, pickIndex) => {
    const role = roleOfChampion.get(decision.championId) ?? decision.chosen.projectedRole ?? null;
    const player = role ? playersById.get(roster[role] ?? "") : undefined;
    const grade = player ? getChampionGrade(player, decision.championId) : "F";
    const nonComfort = (candidate: DraftCandidateBreakdown) => candidate.totalScore - bucketPart(candidate, "comfort");
    const best = decision.ranked.reduce<DraftCandidateBreakdown | null>((top, candidate) => (!top || nonComfort(candidate) > nonComfort(top) ? candidate : top), null);
    const comfortOverBetter =
      best && best.championId !== decision.championId && nonComfort(best) > nonComfort(decision.chosen) && bucketPart(decision.chosen, "comfort") > bucketPart(best, "comfort")
        ? nonComfort(best) - nonComfort(decision.chosen)
        : null;
    return {
      championId: decision.championId,
      role,
      grade,
      offMeta: role ? isOffMeta(decision.championId, role) : false,
      pickIndex,
      choiceRank: decision.chosen.choiceRank ?? 0,
      comfortPart: bucketPart(decision.chosen, "comfort"),
      powerPart: bucketPart(decision.chosen, "power"),
      comfortOverBetter,
    };
  });
  return {
    team,
    opponent,
    side,
    win: completed.simulation?.winnerSide === side,
    draftPower: numeric(own, "draftPower"),
    draftPowerDiff: numeric(own, "draftPower") - numeric(enemy, "draftPower"),
    attribute: numeric(own, "attributeMatchupScore"),
    attributeDiff: numeric(own, "attributeMatchupScore") - numeric(enemy, "attributeMatchupScore"),
    picks,
  };
}

// ─── 2. Efectele de trait pe fază (ca getTeamTraitPhaseEffects) ─────────────
type TraitParts = { setup: number; series: number; signature: number; greed: number };
type TraitRecord = { team: string; parts: TraitParts; early: number; mid: number };

function traitParts(roster: Partial<Record<Role, string>>, assignments: Partial<Record<Role, string>>, gameNumber: number, bo: number): TraitRecord["parts"] {
  const picks = Object.values(assignments).filter((id): id is string => Boolean(id));
  const parts = { setup: 0, series: 0, signature: 0, greed: 0 };
  for (const role of ROLE_ORDER) {
    const player = playersById.get(roster[role] ?? "");
    const championId = assignments[role];
    if (!player || !championId) continue;
    parts.setup += getSetupRatingEffect(player, teamSetupFor(picks, championId));
    parts.series += getSeriesRatingEffect(player, gameNumber, bo);
    const baseFit = playerChampionDraftFit(player.id, championId);
    parts.signature += applyMasteryToFit(player, championId, baseFit) - applyMasteryToFit(player, championId, baseFit, true);
    const tags = new Set(getChampionRoleProfile(champions.find((entry) => entry.id === championId)!, role)?.tags ?? []);
    const personality = getPlayerPersonalityModifiers(player.id, tags, 0, championId, role);
    parts.greed += 3 * (personality.greedCarryAmplifier - personality.greedRiskAmplifier);
  }
  const scale = DRAFT_THINKING_CONFIG.traits.phaseEffectScale / ROLE_ORDER.length;
  return { setup: parts.setup * scale, series: parts.series * scale, signature: parts.signature * scale, greed: parts.greed * scale };
}

function runLeague(seed: number, region: string): TraitRecord[] {
  resetStorage();
  const slugs = regionTeams(region);
  const records: TraitRecord[] = [];
  for (let i = 0; i < slugs.length; i += 1) {
    for (let j = i + 1; j < slugs.length; j += 1) {
      const [left, right] = (i + j + seed) % 2 === 0 ? [slugs[i], slugs[j]] : [slugs[j], slugs[i]];
      let series = createInitialSeries(`b4t${seed}-${region}-${left}-${right}`, "__none__", { bestOf: 3, competition: { type: "league", id: region }, stage: "regular" } as never);
      while (!seriesIsFinished(series)) {
        let game = getCurrentGame(series);
        if (!game) break;
        for (let step = getCurrentStep(game); step; step = getCurrentStep(game)) {
          const choice = getAiChoice(series, game, step, baseSave);
          if (!choice) break;
          game = commitActionToGame(recordBotFocus(game, series, baseSave, step), choice.championId, step.side, step.action, choice.projectedRole);
        }
        const resolved = resolveFinishedDraftAssignments(game, series, baseSave);
        for (const [side, slug] of [["blue", series.blueTeamSlug], ["red", series.redTeamSlug]] as const) {
          const parts = traitParts(rosterOf(baseSave, slug), (side === "blue" ? resolved.assignmentsBlue : resolved.assignmentsRed) as Partial<Record<Role, string>>, resolved.number, series.bo);
          records.push({ team: slug, parts, early: parts.series + parts.signature, mid: parts.series + parts.signature + parts.setup + parts.greed });
        }
        series = { ...series, games: series.games.map((entry) => (entry.number === resolved.number ? resolved : entry)) };
        series = completeCurrentGame(series, baseSave);
        if (seriesIsFinished(series)) break;
        series = advanceSeries(series);
      }
    }
  }
  return records;
}

// ─── Joburile ───────────────────────────────────────────────────────────────
type Job = { kind: "drafts"; team: string; from: number; to: number } | { kind: "traits"; seed: number; region: string };
function buildJobs(): Job[] {
  const jobs: Job[] = [];
  const chunk = Math.max(1, Math.ceil(DRAFTS / 4));
  if (PARTS.has("traits")) for (let seed = 0; seed < SEEDS; seed += 1) for (const region of REGIONS) jobs.push({ kind: "traits", seed, region });
  if (PARTS.has("drafts")) for (const team of TOP) for (let from = 0; from < DRAFTS; from += chunk) jobs.push({ kind: "drafts", team, from, to: Math.min(DRAFTS, from + chunk) });
  return jobs;
}
type JobResult = { job: Job; drafts?: DraftRecord[]; traits?: TraitRecord[] };
function runJob(job: Job): JobResult {
  if (job.kind === "traits") return { job, traits: runLeague(job.seed, job.region) };
  const drafts: DraftRecord[] = [];
  for (let index = job.from; index < job.to; index += 1) drafts.push(runDraft(job.team, index));
  return { job, drafts };
}

function runWorker(index: number): Promise<JobResult[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/b4-draft-diagnostic.ts", "--worker", String(index), "--workers", String(WORKERS), "--drafts", String(DRAFTS), "--seeds", String(SEEDS), "--parts", [...PARTS].join(","), "--comfort-scale", String(COMFORT_SCALE), ...(IDENTITY_FROM ? ["--identity-from", IDENTITY_FROM] : []), ...(ROSTER_SWAP ? ["--roster-swap", ROSTER_SWAP] : [])], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let errors = "";
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (errors += data));
    child.on("close", (code) => {
      const line = output.split("\n").find((entry) => entry.startsWith("@@RESULT@@"));
      if (code !== 0 || !line) reject(new Error(`worker ${index} failed (${code}): ${errors.slice(-2000)}`));
      else resolve(JSON.parse(line.slice("@@RESULT@@".length)));
    });
  });
}

// ─── 3. Jucătorii: puterea pe fază din statistici ───────────────────────────
const ROLE_WEIGHTS: Record<Role, Record<string, number>> = {
  top: { laneControl: 0.28, stability: 0.22, teamfight: 0.2, mapPlay: 0.15, clutch: 0.15 },
  jungle: { mapPlay: 0.3, skirmish: 0.25, stability: 0.15, teamfight: 0.15, clutch: 0.15 },
  mid: { laneControl: 0.22, skirmish: 0.18, mapPlay: 0.2, teamfight: 0.2, clutch: 0.2 },
  adc: { stability: 0.25, teamfight: 0.3, laneControl: 0.15, clutch: 0.2, mapPlay: 0.1 },
  support: { mapPlay: 0.3, teamfight: 0.2, skirmish: 0.15, stability: 0.2, clutch: 0.15 },
};
/** Ca getPlayerPhaseStrength (matchSimulationUtils), cu ponderile unui rol dat. */
function phaseStrength(player: Player, role: Role) {
  const profile = derivePlayerPhaseProfile(player);
  return PHASES.map((phase) => Object.entries(ROLE_WEIGHTS[role]).reduce((sum, [key, weight]) => sum + (profile[phase] as unknown as Record<string, number>)[key] * weight, 0));
}

function playersSection(): string[] {
  const lines = ["## 3. Puterea pe fază din statistici față de OVR", ""];
  const rostered = getBaselinePlayers();
  const points = rostered.map((player) => ({ player, ovr: calculateOverall(player.stats), str: mean(phaseStrength(player, player.role)) }));
  const meanOvr = mean(points.map((point) => point.ovr));
  const meanStr = mean(points.map((point) => point.str));
  const slope = points.reduce((sum, point) => sum + (point.ovr - meanOvr) * (point.str - meanStr), 0) / points.reduce((sum, point) => sum + (point.ovr - meanOvr) ** 2, 0);
  const residual = (point: (typeof points)[number]) => point.str - (meanStr + slope * (point.ovr - meanOvr));
  lines.push(`Pe ${points.length} titulari: puterea medie pe fază = ${f2(meanStr)} + ${slope.toFixed(3)} × (OVR − ${meanOvr.toFixed(1)}). Reziduul mediu pe rol (cât e rolul peste / sub dreapta comună):`, "", "| Rol | Jucători | Reziduu mediu | În puncte de OVR |", "|---|---|---|---|");
  for (const role of ROLE_ORDER) {
    const list = points.filter((point) => point.player.role === role);
    lines.push(`| ${role} | ${list.length} | ${mean(list.map(residual)).toFixed(3)} | ${(mean(list.map(residual)) / slope).toFixed(1)} |`);
  }
  lines.push("", "### Chovy și Ruler", "", "| Jucător | OVR | Statisticile (mec / mac / tfg / clt / con / iq) | Ponderi mid: early / mid / late | Ponderi adc: early / mid / late | Reziduu (puncte OVR) |", "|---|---|---|---|---|---|");
  for (const id of ["chovy", "ruler"]) {
    const player = playersById.get(id);
    if (!player) continue;
    const point = points.find((entry) => entry.player.id === id)!;
    const s = player.stats;
    lines.push(`| ${player.name} (${player.role}) | ${calculateOverall(s)} | ${s.mec} / ${s.mac} / ${s.tfg} / ${s.clt} / ${s.con} / ${s.iq} | ${phaseStrength(player, "mid").map(f2).join(" / ")} | ${phaseStrength(player, "adc").map(f2).join(" / ")} | ${(residual(point) / slope).toFixed(1)} |`);
  }
  lines.push("", "Componentele profilului pe fază (early / mid / late), din `advancedProfile` (nu din cele 6 statistici ale OVR-ului):", "", "| Jucător | laneControl | skirmish | stability | mapPlay | teamfight | clutch |", "|---|---|---|---|---|---|---|");
  for (const id of ["chovy", "ruler"]) {
    const player = playersById.get(id);
    if (!player) continue;
    const profile = derivePlayerPhaseProfile(player);
    const cell = (key: string) => PHASES.map((phase) => f2((profile[phase] as unknown as Record<string, number>)[key])).join(" / ");
    lines.push(`| ${player.name} | ${cell("laneControl")} | ${cell("skirmish")} | ${cell("stability")} | ${cell("mapPlay")} | ${cell("teamfight")} | ${cell("clutch")} |`);
  }
  const primary = (player: Player) => player.advancedProfile?.primary as unknown as Record<string, number> | undefined;
  const chovy = playersById.get("chovy");
  const ruler = playersById.get("ruler");
  if (chovy && ruler && primary(chovy) && primary(ruler)) {
    const keys = Object.keys(primary(chovy)!).filter((key) => typeof primary(chovy)![key] === "number");
    lines.push("", "`advancedProfile.primary` (0–100), Chovy / Ruler:", "", keys.map((key) => `${key} ${primary(chovy)![key]} / ${primary(ruler)![key] ?? "—"}`).join(" · "));
  }
  // Cei mai mari reziduuri negative și pozitive printre titularii cu OVR ≥ 85.
  const stars = points.filter((point) => point.ovr >= 85).sort((a, b) => residual(a) - residual(b));
  const fmt = (point: (typeof points)[number]) => `${point.player.name} (${point.player.role}, ${point.ovr}) ${(residual(point) / slope).toFixed(1)}`;
  lines.push("", `Titularii cu OVR ≥ 85, cel mai jos față de dreaptă: ${stars.slice(0, 6).map(fmt).join("; ")}. Cel mai sus: ${stars.slice(-6).reverse().map(fmt).join("; ")}.`, "");
  return lines;
}

// ─── Raportul ───────────────────────────────────────────────────────────────
function draftsSection(drafts: DraftRecord[]): string[] {
  const lines = [`## 1. Drafturile: ${DRAFTS} de drafturi Bo1 pe echipă (adversarii: celelalte 9 echipe de top, părțile alternate)`, ""];
  lines.push("| Echipa (OVR) | Win | draftPower | Δ draftPower | attributeMatchup | Δ attributeMatchup | Pick-uri A+ | Din care SS/S | Off-meta | Comfort în locul unui pick mai bun | Diferența medie (scor fără comfort) | Comfort în scorul alegerii | Power în scorul alegerii |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const team of TOP) {
    const list = drafts.filter((draft) => draft.team === team);
    const picks = list.flatMap((draft) => draft.picks);
    const over = picks.filter((pick) => pick.comfortOverBetter !== null);
    lines.push(
      `| ${name(team)} (${teamOvr(team).toFixed(1)}) | ${pct(mean(list.map((draft) => Number(draft.win))))} | ${f2(mean(list.map((d) => d.draftPower)))} | ${f2(mean(list.map((d) => d.draftPowerDiff)))} | ${f2(mean(list.map((d) => d.attribute)))} | ${f2(mean(list.map((d) => d.attributeDiff)))} | ${pct(picks.filter((p) => GRADE_RANK[p.grade] >= 4).length / picks.length)} | ${pct(picks.filter((p) => GRADE_RANK[p.grade] >= 5).length / picks.length)} | ${pct(picks.filter((p) => p.offMeta).length / picks.length)} | ${pct(over.length / picks.length)} | ${f2(mean(over.map((p) => p.comfortOverBetter!)))} | ${f2(mean(picks.map((p) => p.comfortPart)))} | ${f2(mean(picks.map((p) => p.powerPart)))} |`,
    );
  }
  lines.push("", "### Pe rol: gradul de mastery al pick-ului și off-meta (% din pick-urile pe rol)", "", `| Echipa | ${ROLE_ORDER.map((role) => `${role}: A+ / off-meta / Δdp`).join(" | ")} |`, `|---|${ROLE_ORDER.map(() => "---").join("|")}|`);
  for (const team of TOP) {
    const list = drafts.filter((draft) => draft.team === team);
    const cells = ROLE_ORDER.map((role) => {
      const rolePicks = list.flatMap((draft) => draft.picks.filter((pick) => pick.role === role));
      const withOff = list.filter((draft) => draft.picks.some((pick) => pick.role === role && pick.offMeta));
      return `${pct(rolePicks.filter((p) => GRADE_RANK[p.grade] >= 4).length / Math.max(1, rolePicks.length))} / ${pct(rolePicks.filter((p) => p.offMeta).length / Math.max(1, rolePicks.length))} / ${withOff.length ? f2(mean(withOff.map((d) => d.draftPowerDiff))) : "—"}`;
    });
    lines.push(`| ${name(team)} | ${cells.join(" | ")} |`);
  }
  lines.push("", "Δdp = media Δ draftPower în drafturile în care pick-ul pe rol e off-meta.", "", "### Ordinea pe roluri: ce rol ia echipa la primul și al doilea pick (%)", "", `| Echipa | ${ROLE_ORDER.map((role) => `${role} (1 / 2)`).join(" | ")} |`, `|---|${ROLE_ORDER.map(() => "---").join("|")}|`);
  for (const team of TOP) {
    const list = drafts.filter((draft) => draft.team === team);
    const share = (index: number, role: Role) => pct(list.filter((draft) => draft.picks[index]?.role === role).length / list.length);
    lines.push(`| ${name(team)} | ${ROLE_ORDER.map((role) => `${share(0, role)} / ${share(1, role)}`).join(" | ")} |`);
  }
  lines.push("", "### Pool-urile (campioni SS / S / A pe rolul jucătorului) și trait-urile de Team Fit", "", "| Echipa | top | jungle | mid | adc | support | shotcaller / follower |", "|---|---|---|---|---|---|---|");
  for (const team of TOP) {
    const roster = rosterOf(baseSave, team);
    const cells = ROLE_ORDER.map((role) => {
      const player = playersById.get(roster[role] ?? "");
      if (!player) return "—";
      const grades = champions.filter((champion) => champion.roles.includes(role)).map((champion) => getChampionGrade(player, champion.id));
      return `${player.name} ${grades.filter((g) => g === "SS").length}/${grades.filter((g) => g === "S").length}/${grades.filter((g) => g === "A").length}`;
    });
    const voices = ROLE_ORDER.map((role) => playersById.get(roster[role] ?? "")).filter((player): player is Player => !!player);
    const shot = voices.filter((player) => getActiveTrait(player, "shotcaller")).map((player) => player.name);
    const follow = voices.filter((player) => getActiveTrait(player, "follower")).map((player) => player.name);
    lines.push(`| ${name(team)} | ${cells.join(" | ")} | ${shot.join(", ") || "—"} / ${follow.join(", ") || "—"} |`);
  }
  const all = drafts.flatMap((draft) => draft.picks);
  lines.push("", `Locul alegerii în lista sortată (choiceRank): 0 în ${pct(all.filter((p) => p.choiceRank === 0).length / all.length)} din pick-uri, media ${f2(mean(all.map((p) => p.choiceRank)))}.`, "");
  return lines;
}

function traitsSection(records: TraitRecord[]): string[] {
  const lines = [`## 2. Efectul trait-urilor pe fază, pe echipă (ligile, ${SEEDS} seed-uri × 1 split, ${records.length} echipă-jocuri)`, "", "Ca în getTeamTraitPhaseEffects: early = seria + signature; mid / late = + pregătirea de echipă + greed. Reper: +1 pe fază ≈ 10 puncte de OVR.", ""];
  const bySlug = new Map<string, TraitRecord[]>();
  for (const record of records) bySlug.set(record.team, [...(bySlug.get(record.team) ?? []), record]);
  const rows = [...bySlug.entries()].map(([team, list]) => ({
    team,
    early: mean(list.map((r) => r.early)),
    mid: mean(list.map((r) => r.mid)),
    min: Math.min(...list.map((r) => r.mid)),
    max: Math.max(...list.map((r) => r.mid)),
    parts: { setup: mean(list.map((r) => r.parts.setup)), series: mean(list.map((r) => r.parts.series)), signature: mean(list.map((r) => r.parts.signature)), greed: mean(list.map((r) => r.parts.greed)) },
  })).sort((a, b) => b.mid - a.mid);
  const mids = rows.map((row) => row.mid);
  lines.push(`Pe echipe (media mid / late): medie ${f2(mean(mids))}, minim ${f2(Math.min(...mids))} (${name(rows.at(-1)!.team)}), maxim ${f2(Math.max(...mids))} (${name(rows[0].team)}); abaterea între echipe ${f2(Math.sqrt(mean(mids.map((v) => (v - mean(mids)) ** 2))))}.`, "");
  lines.push("| Echipa (liga, OVR) | Early | Mid / late | Min–max pe joc (mid) | Seria | Signature | Pregătirea | Greed | Trait-urile de efect |", "|---|---|---|---|---|---|---|---|---|");
  const EFFECT_TRAITS = ["needs_setup", "series_adapter", "fast_starter", "signature_player", "resource_hog", "self_sufficient"];
  for (const row of rows) {
    const roster = rosterOf(baseSave, row.team);
    const owners = ROLE_ORDER.map((role) => playersById.get(roster[role] ?? "")).filter((player): player is Player => !!player).flatMap((player) => (player.traits ?? []).filter((trait) => EFFECT_TRAITS.includes(trait.id)).map((trait) => `${player.name} ${trait.id}${trait.intensity > 1 ? ` ×${trait.intensity}` : ""}`));
    lines.push(`| ${name(row.team)} (${regionOf.get(row.team)?.toUpperCase()}, ${teamOvr(row.team).toFixed(1)}) | ${f2(row.early)} | ${f2(row.mid)} | ${f2(row.min)}–${f2(row.max)} | ${f2(row.parts.series)} | ${f2(row.parts.signature)} | ${f2(row.parts.setup)} | ${f2(row.parts.greed)} | ${owners.join(", ") || "—"} |`);
  }
  // B5.2: limita pe echipă (teamPhaseEffectCap); early / mid de aici sunt sumele înainte de limită.
  const cap = DRAFT_THINKING_CONFIG.traits.teamPhaseEffectCap;
  const hit = (value: number) => Math.abs(value) > cap;
  const clampCap = (value: number) => Math.max(-cap, Math.min(cap, value));
  lines.push("", `Limita ±${cap} pe fază (teamPhaseEffectCap): atinsă în ${pct(records.filter((r) => hit(r.early)).length / records.length)} din echipă-jocuri la early și ${pct(records.filter((r) => hit(r.mid)).length / records.length)} la mid / late (peste: ${pct(records.filter((r) => r.mid > cap).length / records.length)}, sub: ${pct(records.filter((r) => r.mid < -cap).length / records.length)}).`);
  const capRows = rows.map((row) => { const list = bySlug.get(row.team)!; return { team: row.team, hits: list.filter((r) => hit(r.mid)).length / list.length, before: row.mid, after: mean(list.map((r) => clampCap(r.mid))) }; }).filter((row) => row.hits > 0).sort((a, b) => b.hits - a.hits);
  lines.push("", "| Echipa | Limita atinsă (mid) | Mid / late înainte | După limită |", "|---|---|---|---|", ...capRows.map((row) => `| ${name(row.team)} | ${pct(row.hits)} | ${f2(row.before)} | ${f2(row.after)} |`));
  const seriesGames = records.filter((r) => Math.abs(r.parts.series) > 0.01);
  lines.push("", `Jocurile cu efect din serie (series_adapter / fast_starter): ${seriesGames.length}; seria în medie ${f2(mean(seriesGames.map((r) => r.parts.series)))}, totalul mid ${f2(mean(seriesGames.map((r) => r.mid)))} → ${f2(mean(seriesGames.map((r) => clampCap(r.mid))))} după limită.`);
  const share = (key: keyof TraitParts) => mean(rows.map((row) => Math.abs(row.parts[key])));
  lines.push("", `Mărimea medie (în valoare absolută) pe componente: seria ${f2(share("series"))} · signature ${f2(share("signature"))} · pregătirea ${f2(share("setup"))} · greed ${f2(share("greed"))}.`, "");
  return lines;
}

if (workerIndex !== null) {
  const jobs = buildJobs();
  const results: JobResult[] = [];
  for (let index = workerIndex; index < jobs.length; index += WORKERS) results.push(runJob(jobs[index]));
  process.stdout.write(`\n@@RESULT@@${JSON.stringify(results)}\n`);
} else {
  void (async () => {
    const started = Date.now();
    const jobs = buildJobs();
    console.log(`b4-draft-diagnostic: ${jobs.length} jobs, ${WORKERS} workers`);
    const results = (await Promise.all(Array.from({ length: Math.min(WORKERS, Math.max(1, jobs.length)) }, (_, index) => runWorker(index)))).flat();
    const lines = ["# Draftul AI pe echipe, trait-urile și puterea pe fază (PLAYTEST_2 B4)", "", `\`npx tsx scripts/b4-draft-diagnostic.ts --drafts ${DRAFTS} --seeds ${SEEDS}${COMFORT_SCALE !== 1 ? ` --comfort-scale ${COMFORT_SCALE}` : ""}${IDENTITY_FROM ? ` --identity-from ${IDENTITY_FROM}` : ""}${ROSTER_SWAP ? ` --roster-swap ${ROSTER_SWAP}` : ""}\` · ${((Date.now() - started) / 60000).toFixed(1)} min · fără nicio schimbare de cod sau constante.`, ""];
    const drafts = results.flatMap((result) => result.drafts ?? []);
    const traits = results.flatMap((result) => result.traits ?? []);
    if (drafts.length) lines.push(...draftsSection(drafts));
    if (traits.length) lines.push(...traitsSection(traits));
    if (PARTS.has("players")) lines.push(...playersSection());
    if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });
    writeFileSync(`${DIR}/b4-draft-diagnostic-${OUT}.md`, lines.join("\n"));
    writeFileSync(`${DIR}/b4-draft-diagnostic-${OUT}.json`, JSON.stringify({ drafts, traits }));
    console.log(lines.join("\n"));
    console.log(`\nwritten ${DIR}/b4-draft-diagnostic-${OUT}.md`);
  })();
}
