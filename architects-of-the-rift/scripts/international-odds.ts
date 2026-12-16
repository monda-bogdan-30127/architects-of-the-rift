// PLAYTEST_2 B1 — cât de des câștigă fiecare regiune internaționalele, cu simularea reală (draft AI + meci), fără nicio
// schimbare de simulare. Doar măsurătoare: decizia de calibrare se ia cu userul.
//
//   npx tsx scripts/international-odds.ts [--years 200] [--workers 8] [--h2h 100] [--out b1]
//
// Un „an” = First Stand → MSI → Worlds, legate ca în joc (clasamentul regiunilor de la First Stand dă seeding-ul MSI,
// câștigătoarea și clasamentul MSI dau locurile de la Worlds). Echipele calificate: în fiecare ligă, ordinea după
// OVR-ul mediu al titularilor (OVR-ul afișat), cu locurile din internationalFormats.ts; aceleași în fiecare an.
// Fiecare an pornește cu un localStorage gol (în memorie), deci fără istoric, Spirit sau oboseală din anii anteriori;
// în interiorul anului se acumulează, ca în joc. Seed-urile depind de id-urile seriilor (care conțin anul), deci
// rulările sunt reproductibile.
//
// Plus: head-to-head-uri Bo3 cu părțile alternate (Gen.G – T1, Gen.G – HLE, ca tabelul din spec) și profilul echipelor
// de top (Team Fit, trait-uri, mastery, pool). Rezultatul: scripts/.calibration/international-odds-<out>.{md,json}.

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
import { INTERNATIONAL_REGIONS, type InternationalId, type InternationalRegion } from "@/app/data/internationalFormats";
import { getSeriesMeta, type SeriesState } from "@/app/utils/leagueBracket";
import {
  createFirstStand,
  createMsi,
  createWorlds,
  getPlayableSeries,
  resolveInternational,
  type InternationalState,
  type InternationalView,
  type LeaguePlacings,
} from "@/app/utils/internationalBracket";
import {
  commitActionToGame,
  createInitialSeries,
  evaluateDraftGame,
  getAiChoice,
  getCurrentStep,
  resolveFinishedDraftAssignments,
  simulateDraftResult,
} from "@/app/draft-engine/draftEngine";
import type { DraftGameState } from "@/app/draft-engine/draftTypes";
import { simulateAiVsAiSeries } from "@/app/draft-engine/aiSeriesSimulator";
import { calculateOverall } from "@/app/utils/playerUtils";
import { computeTeamFit } from "@/app/utils/playerTraitUtils";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import { champions } from "@/app/data/champions";
import { PLAYER_TRAIT_INFO, isActiveTrait } from "@/app/types/playerTraits";
import type { Role } from "@/app/types/champion";
import { makeSave, playersById, teamsBySlug } from "./draftHarness";

const argv = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : fallback;
};
const YEARS = Number(arg("years", "200"));
const WORKERS = Number(arg("workers", "8"));
const H2H = Number(arg("h2h", "100"));
const OUT = arg("out", "b1");
const workerIndex = argv.includes("--worker") ? Number(arg("worker", "0")) : null;
const DIR = "scripts/.calibration";
const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];

const save = makeSave();
const regionOf = new Map(teams.map((team) => [team.slug, team.region.toLowerCase()]));
const roster = (slug: string) => save.updatedTeamRosters[teamsBySlug.get(slug)?.id ?? slug] ?? {};
const teamOvr = (slug: string) => {
  const values = Object.values(roster(slug)).map((id) => playersById.get(id ?? "")).filter(Boolean).map((player) => calculateOverall(player!.stats));
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
};

// Calificarea: ordinea după OVR mediu în fiecare ligă (locul 1 = cea mai puternică).
const placings = Object.fromEntries(
  INTERNATIONAL_REGIONS.map((region) => [
    region,
    teams.filter((team) => team.region.toLowerCase() === region).map((team) => team.slug).sort((a, b) => teamOvr(b) - teamOvr(a)),
  ]),
) as LeaguePlacings;

type SeriesRecord = { left: string; right: string; winner: string; bestOf: number; leftWins: number; rightWins: number };
type TournamentRecord = { id: InternationalId; year: number; teams: string[]; champion: string; runnerUp: string; series: SeriesRecord[] };
type H2HRecord = { pair: string; seriesWins: number; series: number; gameWins: number; games: number };

function resetStorage() {
  store.clear();
  store.set("rift-draft-save", JSON.stringify(save));
}

function playTournament(initial: InternationalState): { view: InternationalView; record: TournamentRecord } {
  let state = initial;
  const seriesState: SeriesState = {};
  const series: SeriesRecord[] = [];
  let view: InternationalView | null = null;
  for (let guard = 0; guard < 80; guard += 1) {
    const resolved = resolveInternational(state, seriesState);
    state = resolved.state;
    view = resolved.view;
    const playable = getPlayableSeries(view, seriesState);
    if (playable.length === 0) break;
    for (const next of playable) {
      const { result } = simulateAiVsAiSeries(createInitialSeries(next.id, "__none__", getSeriesMeta(next)), save);
      if (!result) throw new Error(`${next.id} ended without a result`);
      seriesState[next.id] = result;
      series.push({ left: next.leftTeamSlug, right: next.rightTeamSlug, winner: result.winnerTeamSlug, bestOf: next.bestOf, leftWins: result.leftWins, rightWins: result.rightWins });
    }
  }
  if (!view || view.currentPhase !== null || !view.championSlug) throw new Error(`${initial.id} ${initial.year} did not finish`);
  return {
    view,
    record: { id: initial.id, year: initial.year, teams: state.teams.map((team) => team.slug), champion: view.championSlug, runnerUp: view.runnerUpSlug ?? "", series },
  };
}

function playYear(year: number): TournamentRecord[] {
  resetStorage();
  const firstStand = playTournament(createFirstStand(year, placings));
  const msi = playTournament(createMsi(year, placings, firstStand.view.regionRanking!));
  const msiChampion = { slug: msi.view.championSlug!, region: regionOf.get(msi.view.championSlug!) as InternationalRegion };
  const worlds = playTournament(createWorlds(year, placings, msiChampion, msi.view.regionRanking!));
  return [firstStand.record, msi.record, worlds.record];
}

/** Bo3 cu părțile alternate; fiecare serie cu storage gol. */
function headToHead(a: string, b: string, count: number, from: number, step: number): H2HRecord {
  const record: H2HRecord = { pair: `${a}-${b}`, seriesWins: 0, series: 0, gameWins: 0, games: 0 };
  for (let index = from; index < count; index += step) {
    resetStorage();
    const [left, right] = index % 2 === 0 ? [a, b] : [b, a];
    const { result } = simulateAiVsAiSeries(createInitialSeries(`h2h-${index}-${left}-${right}`, "__none__", { bestOf: 3, competition: { type: "league", id: "lck" }, stage: "regular" } as never), save);
    if (!result) throw new Error(`h2h ${index} ${left}-${right} without a result`);
    const aWins = left === a ? result.leftWins : result.rightWins;
    const bWins = left === a ? result.rightWins : result.leftWins;
    record.series += 1;
    record.seriesWins += result.winnerTeamSlug === a ? 1 : 0;
    record.gameWins += aWins;
    record.games += aWins + bWins;
  }
  return record;
}

const H2H_PAIRS: [string, string][] = [["geng", "t1"], ["geng", "hle"]];

// ─── Diagnosticul Gen.G: jocuri izolate (draft AI + simulare), diferențele din perspectiva Gen.G ─────────────────────
const DIAG_OPPONENTS = ["t1", "hle", "blg", "lyon"];
type DiagRecord = { opponent: string; games: number; wins: number; factors: Record<string, number>; evaluation: Record<string, number> };

function diagnoseGame(id: string, blue: string, red: string) {
  resetStorage();
  const series = createInitialSeries(`${id}-${blue}-${red}`, "__none__", { bestOf: 1, competition: { type: "league", id: "lck" }, stage: "regular" } as never);
  let game: DraftGameState = series.games[0];
  for (let step = getCurrentStep(game); step; step = getCurrentStep(game)) {
    const choice = getAiChoice(series, game, step, save);
    if (!choice) break;
    game = commitActionToGame(game, choice.championId, step.side, step.action, choice.projectedRole);
  }
  const resolved = resolveFinishedDraftAssignments(game, series, save);
  const simulation = simulateDraftResult(resolved, series, save);
  const { evaluationBlue, evaluationRed } = evaluateDraftGame(resolved, series, save);
  const numeric = (evaluation: object) => Object.fromEntries(Object.entries(evaluation).filter(([, value]) => typeof value === "number")) as Record<string, number>;
  const blueValues = numeric(evaluationBlue);
  const redValues = numeric(evaluationRed);
  return {
    winner: simulation.winnerSide,
    factors: Object.fromEntries((simulation.outcomeFactors ?? []).map((factor) => [factor.key, factor.edgeBlue])) as Record<string, number>,
    evaluation: Object.fromEntries(Object.keys(blueValues).map((key) => [key, blueValues[key] - (redValues[key] ?? 0)])),
  };
}

function diagnose(opponent: string, count: number, from: number, step: number): DiagRecord {
  const record: DiagRecord = { opponent, games: 0, wins: 0, factors: {}, evaluation: {} };
  const add = (target: Record<string, number>, values: Record<string, number>, sign: number) => {
    for (const [key, value] of Object.entries(values)) target[key] = (target[key] ?? 0) + value * sign;
  };
  for (let index = from; index < count; index += step) {
    const gengBlue = index % 2 === 0;
    const result = diagnoseGame(`diag-${index}`, gengBlue ? "geng" : opponent, gengBlue ? opponent : "geng");
    const sign = gengBlue ? 1 : -1;
    record.games += 1;
    record.wins += result.winner === (gengBlue ? "blue" : "red") ? 1 : 0;
    add(record.factors, result.factors, sign);
    add(record.evaluation, result.evaluation, sign);
  }
  return record;
}

// ─── Worker: anii și seriile H2H cu indexul ≡ worker (mod WORKERS) ────────────
if (workerIndex !== null) {
  const tournaments: TournamentRecord[] = [];
  for (let index = workerIndex; index < YEARS; index += WORKERS) tournaments.push(...playYear(3000 + index));
  const h2h = H2H_PAIRS.map(([a, b]) => headToHead(a, b, H2H, workerIndex, WORKERS));
  const diag = DIAG_OPPONENTS.map((opponent) => diagnose(opponent, H2H, workerIndex, WORKERS));
  process.stdout.write(`\n@@RESULT@@${JSON.stringify({ tournaments, h2h, diag })}\n`);
} else {
  void main();
}

function runWorker(index: number): Promise<{ tournaments: TournamentRecord[]; h2h: H2HRecord[]; diag: DiagRecord[] }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/international-odds.ts", "--worker", String(index), "--workers", String(WORKERS), "--years", String(YEARS), "--h2h", String(H2H)], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let errors = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (errors += chunk));
    child.on("close", (code) => {
      const line = output.split("\n").find((entry) => entry.startsWith("@@RESULT@@"));
      if (code !== 0 || !line) reject(new Error(`worker ${index} failed (${code}):\n${errors.slice(-2000)}`));
      else resolve(JSON.parse(line.slice("@@RESULT@@".length)));
    });
  });
}

const pct = (part: number, total: number) => (total ? `${((part / total) * 100).toFixed(1)}%` : "—");
const name = (slug: string) => teamsBySlug.get(slug)?.name ?? slug;
const label = (slug: string) => `${name(slug)} (${(regionOf.get(slug) ?? "?").toUpperCase()}, ${teamOvr(slug).toFixed(1)})`;

/** Profilul unei echipe: Team Fit, trait-urile active, mastery și pool-ul (câți campioni A+ pe rol). */
function teamProfile(slug: string): string[] {
  const teamRoster = roster(slug) as Partial<Record<Role, string>>;
  const fit = computeTeamFit(teamRoster);
  const lines = [`**${label(slug)}**`, ""];
  lines.push(`- Team Fit: resources ${fit.resources.level} (${fit.resources.hogCount} resource hogs / max ${fit.resources.max}) · comms ${fit.comms.level ?? "—"} (${fit.comms.average?.toFixed(1) ?? "—"})`);
  if (fit.warnings.length) lines.push(`- Team Fit warnings: ${fit.warnings.join("; ")}`);
  if (fit.notes.length) lines.push(`- Team Fit notes: ${fit.notes.join("; ")}`);
  if (fit.advice.length) lines.push(`- Team Fit advice: ${fit.advice.map((entry) => `[${entry.level}] ${entry.text}`).join("; ")}`);
  lines.push("", "| Rol | Jucător | OVR | Trait-uri active | Campioni S/SS · A · B pe rol |", "|---|---|---|---|---|");
  for (const role of ROLES) {
    const player = playersById.get(teamRoster[role] ?? "");
    if (!player) continue;
    const traits = (player.traits ?? []).filter(isActiveTrait).map((trait) => `${PLAYER_TRAIT_INFO[trait.id].label}${trait.intensity === 2 ? " ●" : ""}`).join(", ") || "—";
    const grades = champions.filter((champion) => champion.roles.includes(role)).map((champion) => getChampionGrade(player, champion.id));
    const count = (list: string[]) => grades.filter((grade) => list.includes(grade)).length;
    lines.push(`| ${role} | ${player.name} | ${calculateOverall(player.stats)} | ${traits} | ${count(["S", "SS"])} · ${count(["A"])} · ${count(["B"])} |`);
  }
  return lines;
}

async function main() {
  const started = Date.now();
  console.log(`international-odds: ${YEARS} years × (First Stand, MSI, Worlds) + ${H2H} Bo3 per H2H pair, ${WORKERS} workers`);
  const parts = await Promise.all(Array.from({ length: WORKERS }, (_, index) => runWorker(index)));
  const tournaments = parts.flatMap((part) => part.tournaments).sort((a, b) => a.year - b.year);
  const h2h = H2H_PAIRS.map(([a, b]) => {
    const records = parts.map((part) => part.h2h.find((entry) => entry.pair === `${a}-${b}`)!);
    return records.reduce((sum, entry) => ({ ...sum, seriesWins: sum.seriesWins + entry.seriesWins, series: sum.series + entry.series, gameWins: sum.gameWins + entry.gameWins, games: sum.games + entry.games }), { pair: `${a}-${b}`, seriesWins: 0, series: 0, gameWins: 0, games: 0 });
  });
  const diag = DIAG_OPPONENTS.map((opponent) => {
    const total: DiagRecord = { opponent, games: 0, wins: 0, factors: {}, evaluation: {} };
    for (const part of parts) {
      const entry = part.diag.find((item) => item.opponent === opponent)!;
      total.games += entry.games;
      total.wins += entry.wins;
      for (const [key, value] of Object.entries(entry.factors)) total.factors[key] = (total.factors[key] ?? 0) + value;
      for (const [key, value] of Object.entries(entry.evaluation)) total.evaluation[key] = (total.evaluation[key] ?? 0) + value;
    }
    return total;
  });
  const minutes = ((Date.now() - started) / 60000).toFixed(1);

  const lines: string[] = [];
  lines.push(`# Internaționalele cu simularea reală (PLAYTEST_2 B1)`, "");
  lines.push(`\`npx tsx scripts/international-odds.ts --years ${YEARS} --h2h ${H2H}\` · ${minutes} min · fără nicio schimbare de simulare.`, "");
  lines.push("## Echipele calificate (după OVR mediu, aceleași în fiecare an)", "");
  for (const region of INTERNATIONAL_REGIONS) lines.push(`- **${region.toUpperCase()}**: ${placings[region].slice(0, 5).map((slug, index) => `${index + 1}. ${name(slug)} ${teamOvr(slug).toFixed(1)}`).join(" · ")}`);
  lines.push("");

  const ids: InternationalId[] = ["first-stand", "msi", "worlds"];
  const titles = (id: InternationalId) => tournaments.filter((entry) => entry.id === id);
  lines.push("## Titlurile pe regiune", "", "| Regiune | First Stand | MSI | Worlds | Total |", "|---|---|---|---|---|");
  for (const region of INTERNATIONAL_REGIONS) {
    const cells = ids.map((id) => {
      const list = titles(id);
      return pct(list.filter((entry) => regionOf.get(entry.champion) === region).length, list.length);
    });
    const total = tournaments.filter((entry) => regionOf.get(entry.champion) === region).length;
    lines.push(`| ${region.toUpperCase()} | ${cells.join(" | ")} | ${pct(total, tournaments.length)} |`);
  }
  lines.push("", "Finalistele pe regiune (campioana + finalista, din 2 locuri pe finală):", "", "| Regiune | First Stand | MSI | Worlds |", "|---|---|---|---|");
  for (const region of INTERNATIONAL_REGIONS) {
    const cells = ids.map((id) => {
      const list = titles(id);
      return pct(list.filter((entry) => regionOf.get(entry.champion) === region).length + list.filter((entry) => regionOf.get(entry.runnerUp) === region).length, list.length * 2);
    });
    lines.push(`| ${region.toUpperCase()} | ${cells.join(" | ")} |`);
  }

  lines.push("", "## Titlurile și finalele pe echipă", "", "| Echipă | Participări | FS titluri / finale | MSI titluri / finale | Worlds titluri / finale |", "|---|---|---|---|---|");
  const slugs = [...new Set(tournaments.flatMap((entry) => entry.teams))];
  const rows = slugs.map((slug) => {
    const cells = ids.map((id) => {
      const list = titles(id);
      const played = list.filter((entry) => entry.teams.includes(slug)).length;
      const won = list.filter((entry) => entry.champion === slug).length;
      const finals = won + list.filter((entry) => entry.runnerUp === slug).length;
      return { played, won, finals, text: played ? `${pct(won, played)} / ${pct(finals, played)}` : "—" };
    });
    return { slug, cells, wins: cells.reduce((sum, cell) => sum + cell.won, 0) };
  }).sort((a, b) => b.wins - a.wins || teamOvr(b.slug) - teamOvr(a.slug));
  for (const row of rows) lines.push(`| ${label(row.slug)} | ${row.cells.map((cell) => cell.played).join(" / ")} | ${row.cells.map((cell) => cell.text).join(" | ")} |`);

  lines.push("", "## Win rate pe serii între regiuni (rândul contra coloanei)", "", `| | ${INTERNATIONAL_REGIONS.map((region) => region.toUpperCase()).join(" | ")} |`, `|---|${INTERNATIONAL_REGIONS.map(() => "---").join("|")}|`);
  const allSeries = tournaments.flatMap((entry) => entry.series);
  for (const a of INTERNATIONAL_REGIONS) {
    const cells = INTERNATIONAL_REGIONS.map((b) => {
      if (a === b) return "—";
      const between = allSeries.filter((series) => [regionOf.get(series.left), regionOf.get(series.right)].sort().join() === [a, b].sort().join());
      const wins = between.filter((series) => regionOf.get(series.winner) === a).length;
      return `${pct(wins, between.length)} (${between.length})`;
    });
    lines.push(`| **${a.toUpperCase()}** | ${cells.join(" | ")} |`);
  }
  lines.push("", "Pe format (toate perechile între regiuni diferite, LCK + LPL contra LEC + LCS):", "");
  for (const bestOf of [1, 3, 5]) {
    const cross = allSeries.filter((series) => series.bestOf === bestOf && isEast(series.left) !== isEast(series.right));
    const eastWins = cross.filter((series) => isEast(series.winner)).length;
    lines.push(`- Bo${bestOf}: LCK/LPL câștigă ${pct(eastWins, cross.length)} din ${cross.length} serii`);
  }

  lines.push("", "## Head-to-head (Bo3, părțile alternate, storage gol la fiecare serie)", "", "| Pereche | Serii câștigate de prima | Jocuri câștigate de prima |", "|---|---|---|");
  for (const entry of h2h) {
    const [a, b] = H2H_PAIRS.find(([x, y]) => `${x}-${y}` === entry.pair)!;
    lines.push(`| ${name(a)} – ${name(b)} | ${pct(entry.seriesWins, entry.series)} (${entry.seriesWins}/${entry.series}) | ${pct(entry.gameWins, entry.games)} (${entry.gameWins}/${entry.games}) |`);
  }
  // Win rate-ul pe serii al echipelor de top în turnee, contra tuturor.
  lines.push("", "Win rate pe serii în turnee (toți adversarii):", "");
  for (const slug of ["geng", "t1", "hle", "blg", "lyon"]) {
    const own = allSeries.filter((series) => series.left === slug || series.right === slug);
    lines.push(`- ${label(slug)}: ${pct(own.filter((series) => series.winner === slug).length, own.length)} din ${own.length}`);
  }

  lines.push("", `## Diagnosticul Gen.G: ${H2H} jocuri izolate pe adversar (Bo1, părțile alternate)`, "");
  lines.push("Media diferenței pe joc, din perspectiva Gen.G (pozitiv = în favoarea Gen.G). Factorii simulării (`outcomeFactors`, edge pe total) și componentele evaluării draftului.", "");
  const factorKeys = [...new Set(diag.flatMap((entry) => Object.keys(entry.factors)))];
  lines.push(`| Factor | ${diag.map((entry) => `vs ${name(entry.opponent)}`).join(" | ")} |`, `|---|${diag.map(() => "---").join("|")}|`);
  lines.push(`| **Jocuri câștigate** | ${diag.map((entry) => pct(entry.wins, entry.games)).join(" | ")} |`);
  for (const key of factorKeys) lines.push(`| ${key} | ${diag.map((entry) => ((entry.factors[key] ?? 0) / Math.max(1, entry.games)).toFixed(2)).join(" | ")} |`);
  const evalKeys = [...new Set(diag.flatMap((entry) => Object.keys(entry.evaluation)))]
    .map((key) => ({ key, size: diag.reduce((sum, entry) => sum + Math.abs((entry.evaluation[key] ?? 0) / Math.max(1, entry.games)), 0) }))
    .sort((a, b) => b.size - a.size)
    .slice(0, 14);
  lines.push("", `| Evaluarea draftului | ${diag.map((entry) => `vs ${name(entry.opponent)}`).join(" | ")} |`, `|---|${diag.map(() => "---").join("|")}|`);
  for (const { key } of evalKeys) lines.push(`| ${key} | ${diag.map((entry) => ((entry.evaluation[key] ?? 0) / Math.max(1, entry.games)).toFixed(2)).join(" | ")} |`);

  lines.push("", "## Profilul echipelor (pentru explicația Gen.G)", "");
  for (const slug of ["geng", "t1", "hle", "lyon"]) lines.push(...teamProfile(slug), "");

  if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });
  writeFileSync(`${DIR}/international-odds-${OUT}.md`, lines.join("\n"));
  writeFileSync(`${DIR}/international-odds-${OUT}.json`, JSON.stringify({ placings, tournaments, h2h, diag }));
  console.log(lines.join("\n"));
  console.log(`\nwritten ${DIR}/international-odds-${OUT}.md`);
}

function isEast(slug: string) {
  const region = regionOf.get(slug);
  return region === "lck" || region === "lpl";
}
