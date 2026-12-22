// GAME_FLOW_CONSISTENCY — măsurătoarea: durata, kill-urile și „why it ended” pe toate jocurile din ligi.
// Fără nicio schimbare în simulare: citește doar rezultatul fiecărui joc (flow, gameLength, reason, playerScores).
//
//   npx tsx scripts/game-flow.ts [--seeds 3] [--out main]
//
// Rezultatul: scripts/.calibration/game-flow-<out>.{md,json}. Câte un split (single round robin Bo3, storage acumulat)
// în fiecare ligă, pe S seed-uri, un proces pe (seed, ligă).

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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { teams } from "@/app/data/teams";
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
import { ROLE_ORDER } from "@/app/draft-engine/draftTypes";
import type { Role } from "@/app/types/champion";
import { makeSave } from "./draftHarness";

const argv = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : fallback;
};
const SEEDS = Number(arg("seeds", "3"));
const SPLITS = Number(arg("splits", "1"));
/** --compare <out>: câștigătorii comparați joc cu joc cu rularea scripts/.calibration/game-flow-<out>.json. */
const COMPARE = arg("compare", "");
const OUT = arg("out", "main");
const REGIONS = ["lck", "lpl", "lec", "lcs"] as const;
const FLOWS = ["stomp", "controlled", "back-and-forth", "comeback", "late-decider"] as const;

/** Worlds 2026 Main Event (KDA_WORLDS_2026 §1.1), ca în kda-calibration.ts. */
const REAL: Record<Role, { kda: number; kp: number }> = {
  top: { kda: 2.63, kp: 53 },
  jungle: { kda: 3.57, kp: 74 },
  mid: { kda: 3.94, kp: 68 },
  adc: { kda: 3.55, kp: 68 },
  support: { kda: 3.5, kp: 77 },
};

type PlayerRow = { role: Role; k: number; d: number; a: number; teamKills: number; score: number };
type GameRow = {
  id: string;
  split: number;
  winner: string;
  mvpRole: string;
  flow: string;
  profile: string;
  minutes: number;
  winnerKills: number;
  loserKills: number;
  reason: string;
  maxKa: number;
  maxKaRole: string;
  players: PlayerRow[];
};

const baseSave = makeSave();
const regionTeams = (region: string) => teams.filter((team) => team.region.toLowerCase() === region).map((team) => team.slug);
const toMinutes = (length: string) => {
  const [m, s] = length.split(":").map(Number);
  return m + (s || 0) / 60;
};

function runLeague(seed: number, region: string): GameRow[] {
  store.clear();
  store.set("rift-draft-save", JSON.stringify(baseSave));
  const slugs = regionTeams(region);
  const rows: GameRow[] = [];
  for (let split = 0; split < SPLITS; split += 1)
  for (let i = 0; i < slugs.length; i += 1) {
    for (let j = i + 1; j < slugs.length; j += 1) {
      const [left, right] = (i + j + seed) % 2 === 0 ? [slugs[i], slugs[j]] : [slugs[j], slugs[i]];
      let series = createInitialSeries(`gf${seed}${split ? `s${split}` : ""}-${region}-${left}-${right}`, "__none__", { bestOf: 3, competition: { type: "league", id: region }, stage: "regular" } as never);
      while (!seriesIsFinished(series)) {
        let game = getCurrentGame(series);
        if (!game) break;
        for (let step = getCurrentStep(game); step; step = getCurrentStep(game)) {
          const choice = getAiChoice(series, game, step, baseSave);
          if (!choice) break;
          game = commitActionToGame(recordBotFocus(game, series, baseSave, step), choice.championId, step.side, step.action, choice.projectedRole);
        }
        const resolved = resolveFinishedDraftAssignments(game, series, baseSave);
        series = { ...series, games: series.games.map((entry) => (entry.number === resolved.number ? resolved : entry)) };
        series = completeCurrentGame(series, baseSave);
        const sim = series.games.find((entry) => entry.number === resolved.number)?.simulation;
        if (sim) {
          const scores = sim.playerScores ?? [];
          const kills = { blue: 0, red: 0 };
          for (const score of scores) kills[score.side as "blue" | "red"] += score.kills;
          let maxKa = -1;
          let maxKaRole = "";
          for (const score of scores) {
            if (score.kills + score.assists > maxKa) {
              maxKa = score.kills + score.assists;
              maxKaRole = score.role;
            }
          }
          rows.push({
            id: `${series.seriesId}:g${resolved.number}`,
            split,
            winner: sim.winnerSide === "blue" ? series.blueTeamSlug : series.redTeamSlug,
            mvpRole: scores.find((score) => score.playerId === sim.mvpPlayerId)?.role ?? "",
            flow: sim.flow,
            profile: sim.matchProfile,
            minutes: toMinutes(sim.gameLength),
            winnerKills: kills[sim.winnerSide],
            loserKills: kills[sim.winnerSide === "blue" ? "red" : "blue"],
            reason: sim.reason,
            maxKa,
            maxKaRole,
            players: scores.map((score) => ({ role: score.role as Role, k: score.kills, d: score.deaths, a: score.assists, teamKills: kills[score.side as "blue" | "red"], score: score.score })),
          });
        }
        if (seriesIsFinished(series)) break;
        series = advanceSeries(series);
      }
    }
  }
  return rows;
}

type Job = { seed: number; region: string };
const jobs: Job[] = [];
for (let seed = 0; seed < SEEDS; seed += 1) for (const region of REGIONS) jobs.push({ seed, region });

const workerIndex = argv.includes("--worker") ? Number(arg("worker", "0")) : null;
if (workerIndex !== null) {
  const job = jobs[workerIndex];
  process.stdout.write(`@@RESULT@@${JSON.stringify(runLeague(job.seed, job.region))}\n`);
  process.exit(0);
}

function runWorker(index: number): Promise<GameRow[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/game-flow.ts", "--worker", String(index), "--seeds", String(SEEDS), "--splits", String(SPLITS)], { stdio: ["ignore", "pipe", "pipe"] });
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

// ─── Raportul ───────────────────────────────────────────────────────────────
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const f1 = (value: number) => value.toFixed(1);
const f2 = (value: number) => value.toFixed(2);
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const quantile = (values: number[], q: number) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};
const share = (rows: GameRow[], test: (row: GameRow) => boolean) => (rows.length ? rows.filter(test).length / rows.length : 0);
const BUCKETS: [string, (minutes: number) => boolean][] = [
  ["<25", (m) => m < 25],
  ["25–30", (m) => m >= 25 && m < 30],
  ["30–35", (m) => m >= 30 && m < 35],
  [">35", (m) => m >= 35],
];

function lengthRow(label: string, rows: GameRow[]) {
  const minutes = rows.map((row) => row.minutes);
  return `| ${label} | ${rows.length} | ${pct(rows.length / Math.max(1, all.length))} | ${f1(mean(minutes))} | ${f1(quantile(minutes, 0))}–${f1(quantile(minutes, 0.999))} | ${f1(quantile(minutes, 0.5))} | ${pct(share(rows, (row) => row.minutes < 25))} | ${pct(share(rows, (row) => row.minutes > 40))} |`;
}

let all: GameRow[] = [];

async function main() {
  const started = Date.now();
  const results = await Promise.all(jobs.map((_, index) => runWorker(index)));
  all = results.flat();
  const lines: string[] = [
    `# Durata, kill-urile și „why it ended” (GAME_FLOW_CONSISTENCY)`,
    "",
    `\`npx tsx scripts/game-flow.ts --seeds ${SEEDS} --out ${OUT}\` · ${((Date.now() - started) / 60000).toFixed(1)} min · ${all.length} jocuri (toate ligile, ${SEEDS} seed-uri × ${SPLITS} split-uri la rând, Bo3) · fără nicio schimbare în simulare.`,
    "",
    "## 1. Durata (minute)",
    "",
    "Ținte (GAME_FLOW §1): media 30–33, sub 25 de minute 8–15%, peste 40 de minute 3–8%.",
    "",
    "| Flow | Jocuri | Cota | Media | Min–max | Mediana | < 25 min | > 40 min |",
    "|---|---|---|---|---|---|---|---|",
    lengthRow("toate", all),
    ...FLOWS.map((flow) => lengthRow(flow, all.filter((row) => row.flow === flow))),
    "",
    "Pe profilul de meci (`matchProfile`):",
    "",
    "| Profil | Jocuri | Cota | Media | Min–max | Mediana | < 25 min | > 40 min |",
    "|---|---|---|---|---|---|---|---|",
    ...[...new Set(all.map((row) => row.profile))].sort().map((profile) => lengthRow(profile, all.filter((row) => row.profile === profile))),
    "",
    "## 2. Kill-urile",
    "",
    "Ținta: ~13,2 kill-uri pe echipă (Worlds 2026, `KDA_WORLDS_2026.md`).",
    "",
    "| Flow | Kill-uri pe echipă | Câștigătorul | Învinsul | Total pe minut | Cota câștigătorului (medie) | p10–p90 cota | Câștigătorul cu mai puține kill-uri |",
    "|---|---|---|---|---|---|---|---|",
  ];
  const killRow = (label: string, rows: GameRow[]) => {
    const shares = rows.map((row) => row.winnerKills / Math.max(1, row.winnerKills + row.loserKills));
    return `| ${label} | ${f1(mean(rows.map((row) => (row.winnerKills + row.loserKills) / 2)))} | ${f1(mean(rows.map((row) => row.winnerKills)))} | ${f1(mean(rows.map((row) => row.loserKills)))} | ${f2(mean(rows.map((row) => (row.winnerKills + row.loserKills) / row.minutes)))} | ${f2(mean(shares))} | ${f2(quantile(shares, 0.1))}–${f2(quantile(shares, 0.9))} | ${pct(share(rows, (row) => row.winnerKills < row.loserKills))} |`;
  };
  lines.push(killRow("toate", all), ...FLOWS.map((flow) => killRow(flow, all.filter((row) => row.flow === flow))), "");
  lines.push("Pe intervale de durată:", "", "| Durata | Jocuri | Kill-uri pe echipă | Total pe minut | Cota câștigătorului |", "|---|---|---|---|---|");
  for (const [label, test] of BUCKETS) {
    const rows = all.filter((row) => test(row.minutes));
    lines.push(`| ${label} | ${rows.length} | ${f1(mean(rows.map((row) => (row.winnerKills + row.loserKills) / 2)))} | ${f2(mean(rows.map((row) => (row.winnerKills + row.loserKills) / row.minutes)))} | ${f2(mean(rows.map((row) => row.winnerKills / Math.max(1, row.winnerKills + row.loserKills))))} |`);
  }

  lines.push("", "## 3. KDA și KP pe rol față de Worlds 2026 (ținta: ±10%)", "", "| Rol | K / D / A pe joc | KDA | Worlds | Δ | KP | Worlds | Δ |", "|---|---|---|---|---|---|---|---|");
  const roleRows: Record<string, unknown> = {};
  for (const role of ROLE_ORDER) {
    const rows = all.flatMap((game) => game.players.filter((player) => player.role === role));
    const k = mean(rows.map((row) => row.k));
    const d = mean(rows.map((row) => row.d));
    const a = mean(rows.map((row) => row.a));
    const kda = (k + a) / Math.max(0.001, d);
    const kp = 100 * mean(rows.filter((row) => row.teamKills > 0).map((row) => (row.k + row.a) / row.teamKills));
    roleRows[role] = { k, d, a, kda, kp };
    lines.push(`| ${role} | ${f1(k)} / ${f1(d)} / ${f1(a)} | ${f2(kda)} | ${REAL[role].kda} | ${pct(kda / REAL[role].kda - 1)} | ${f1(kp)}% | ${REAL[role].kp}% | ${pct(kp / REAL[role].kp - 1)} |`);
  }

  lines.push("", "## 4. „Why it ended” pe intervale de durată", "", "Cota jocurilor din interval în care motivul apare (oricare din cele două). Ținta: „late game scaling advantage” sub 30 de minute = 0.", "");
  const labels = [...new Set(all.flatMap((row) => row.reason.split(" + ").map((entry) => entry.trim())).filter(Boolean))].sort();
  lines.push(`| Motiv | ${BUCKETS.map(([label]) => label).join(" | ")} |`, `|---|${BUCKETS.map(() => "---").join("|")}|`);
  for (const label of labels) {
    lines.push(`| ${label} | ${BUCKETS.map(([, test]) => {
      const rows = all.filter((row) => test(row.minutes));
      return pct(share(rows, (row) => row.reason.split(" + ").map((entry) => entry.trim()).includes(label)));
    }).join(" | ")} |`);
  }
  lines.push(`| (jocuri) | ${BUCKETS.map(([, test]) => all.filter((row) => test(row.minutes)).length).join(" | ")} |`);
  lines.push("", "Pe flow (cota jocurilor):", "", `| Motiv | ${FLOWS.join(" | ")} |`, `|---|${FLOWS.map(() => "---").join("|")}|`);
  for (const label of labels) {
    lines.push(`| ${label} | ${FLOWS.map((flow) => pct(share(all.filter((row) => row.flow === flow), (row) => row.reason.split(" + ").map((entry) => entry.trim()).includes(label)))).join(" | ")} |`);
  }
  const lateUnder30 = all.filter((row) => row.minutes < 30 && /late game scaling advantage|stronger late-game closeout/.test(row.reason));
  lines.push("", `Motive de late („late game scaling advantage” / „stronger late-game closeout”) în jocuri sub 30 de minute: **${lateUnder30.length}** (${pct(lateUnder30.length / Math.max(1, all.filter((row) => row.minutes < 30).length))} din ele).`);

  const short = all.filter((row) => row.minutes < 25);
  const flagged = short.filter((row) => row.maxKa >= 20);
  const byRole = ROLE_ORDER.map((role) => `${role} ${flagged.filter((row) => row.maxKaRole === role).length}`).join(", ");
  lines.push(
    "",
    "## 5. Cazul raportat: un jucător cu kill-uri + asist-uri ≥ 20 într-un joc sub 25 de minute",
    "",
    `Jocuri sub 25 de minute: ${short.length}. Cu un jucător la K + A ≥ 20: **${flagged.length}** (${pct(flagged.length / Math.max(1, short.length))}; ținta < 2%). Pe rolul jucătorului: ${byRole}.`,
    `Pe toate jocurile: K + A ≥ 20 în ${pct(share(all, (row) => row.maxKa >= 20))}; maximul K + A pe joc, mediana ${quantile(all.map((row) => row.maxKa), 0.5)}, p95 ${quantile(all.map((row) => row.maxKa), 0.95)}.`,
  );

  lines.push("", "## 6. Notele și MVP-ul pe rol", "", "| Rol | Nota medie | p10 | p90 | Nota ≥ 8,6 | MVP-ul jocului |", "|---|---|---|---|---|---|");
  for (const role of ROLE_ORDER) {
    const scores = all.flatMap((game) => game.players.filter((player) => player.role === role).map((player) => player.score));
    lines.push(`| ${role} | ${f2(mean(scores))} | ${f1(quantile(scores, 0.1))} | ${f1(quantile(scores, 0.9))} | ${pct(scores.filter((score) => score >= 8.6).length / Math.max(1, scores.length))} | ${pct(share(all, (row) => row.mvpRole === role))} |`);
  }

  if (COMPARE) {
    const other = JSON.parse(readFileSync(`scripts/.calibration/game-flow-${COMPARE}.json`, "utf8")).rows as { id: string; split: number; winner: string }[];
    const byId = new Map(other.map((row) => [row.id, row]));
    lines.push("", `## 7. Câștigătorii față de \`${COMPARE}\` (aceleași seed-uri, joc cu joc)`, "", "| Split | Jocuri comparate | Câștigător schimbat | Doar în una din rulări |", "|---|---|---|---|");
    for (let split = 0; split < SPLITS; split += 1) {
      const rows = all.filter((row) => row.split === split);
      const matched = rows.filter((row) => byId.has(row.id));
      const changed = matched.filter((row) => byId.get(row.id)!.winner !== row.winner);
      const onlyOne = rows.length - matched.length + other.filter((row) => (row.split ?? 0) === split && !rows.some((entry) => entry.id === row.id)).length;
      lines.push(`| ${split + 1} | ${matched.length} | ${changed.length} (${pct(changed.length / Math.max(1, matched.length))}) | ${onlyOne} |`);
    }
    const firstGames = all.filter((row) => row.split === 0 && row.id.endsWith(":g1") && byId.has(row.id));
    lines.push("", `Doar jocul 1 al seriilor din primul split: ${firstGames.filter((row) => byId.get(row.id)!.winner !== row.winner).length} schimbați din ${firstGames.length}.`);
  }

  const dir = "scripts/.calibration";
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/game-flow-${OUT}.md`, `${lines.join("\n")}\n`);
  writeFileSync(`${dir}/game-flow-${OUT}.json`, JSON.stringify({ games: all.length, roles: roleRows, lateUnder30: lateUnder30.length, shortFlagged: flagged.length, short: short.length, rows: all.map(({ players: _players, ...row }) => row) }));
  console.log(lines.join("\n"));
  console.log(`\nwritten ${dir}/game-flow-${OUT}.md`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
