// Hash-ul pe mai multe split-uri (STORAGE_COMPACTION §5.2): N split-uri LPL la rând, prin simulator, cu localStorage
// emulat. Amprenta (sim-fingerprint) nu are localStorage; aici simularea citește istoricul, sezonul pe echipă și MVP-urile
// scrise de split-urile anterioare, deci o schimbare la felul în care se salvează (jurnalul de commit, arhiva) care ar
// atinge ce citește simularea schimbă hash-ul. 7 split-uri = Winter 2027 → Winter 2029: două treceri în anul nou, a doua
// cu comasarea arhivei pe 2027.
//
//   npx tsx scripts/multi-split-hash.ts [splits=7]
//
// Hash-ul: rezultatul fiecărei serii, jurnalul fiecărui split (campion, K/D/A, nota) și, la final, istoricul jucătorilor,
// sezonul pe echipă și MVP-urile. Arhiva nu intră (comasarea o schimbă intenționat; simularea n-o citește).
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
import { teams } from "@/app/data/teams";
import { getLeagueFormat } from "@/app/data/leagueFormats";
import { buildRoundRobinSchedule, buildStandings, resolveBracket, getCurrentPlayoffRound, type SeriesState } from "@/app/utils/leagueBracket";
import { createInitialSeries } from "@/app/draft-engine/draftEngine";
import { simulateAiVsAiSeries } from "@/app/draft-engine/aiSeriesSimulator";
import { makeSave } from "@/scripts/draftHarness";
import * as gameLog from "@/app/draft-engine/gameLogStorage";
import * as safeStorage from "@/app/utils/safeStorage";
import { getCurrentSplitInfo, incrementSplit } from "@/app/utils/splitHistoryStorage";

type Optional = {
  runAtomically?: (fn: () => void) => boolean;
  compactSplitArchive?: (year: number, commit?: (step: () => void) => boolean) => unknown;
  getLastJournalSize?: () => number;
};
const atomic = (safeStorage as Optional).runAtomically ?? ((fn: () => void) => (fn(), true));
const compact = (gameLog as Optional).compactSplitArchive;

const splits = Number(process.argv[2] ?? 7);
const region = "lpl";
const lplTeams = teams.filter((team) => team.region.toLowerCase() === region);
const base = makeSave();
const updatedTeamRosters = Object.fromEntries(Object.entries(base.updatedTeamRosters).filter(([id]) => lplTeams.some((team) => team.id === id)));
const save = { ...base, region, controlledTeamSlug: "__none__", updatedTeamRosters };
store.set("rift-draft-save", JSON.stringify(save));

const hash = createHash("sha1");
const started = Date.now();
for (let index = 0; index < splits; index += 1) {
  const { year, split } = getCurrentSplitInfo();
  const format = getLeagueFormat(region, "current");
  const schedule = buildRoundRobinSchedule(region, 1);
  const state: SeriesState = {};
  const play = (id: string) => {
    let result: ReturnType<typeof simulateAiVsAiSeries>["result"] = null as never;
    // Ca în joc: seria se salvează într-un singur commit.
    const saved = atomic(() => {
      result = simulateAiVsAiSeries(createInitialSeries(id, "__none__"), save).result;
    });
    if (!saved) throw new Error(`series ${id} was not saved`);
    const outcome = result as unknown as { winnerTeamSlug?: string; leftWins?: number; rightWins?: number };
    state[id] = { ...(result as object), completedAt: 0, resolution: "simulated" } as SeriesState[string];
    hash.update(`${id}:${outcome?.winnerTeamSlug}:${outcome?.leftWins}-${outcome?.rightWins};`);
  };
  for (const series of schedule) play(series.id);
  const seeds = buildStandings(region, schedule, state, "current").slice(0, format.bracket.teams).map((row) => row.team.slug);
  for (let guard = 0; guard < 20; guard += 1) {
    const matches = resolveBracket(region, format, seeds, state);
    const round = getCurrentPlayoffRound(format, matches);
    if (round === null) break;
    for (const match of matches) if (match.template.round === round && match.series && !match.result) play(match.series.id);
  }
  hash.update(JSON.stringify(gameLog.readGameLog().map((row) => [row.playerId, row.championId, row.kills, row.deaths, row.assists, row.score])));
  // Sfârșitul split-ului, ca în finishSeason: arhiva și split-ul următor într-un commit, apoi comasarea (după Summer)
  // în commit-urile ei.
  const before = JSON.stringify(gameLog.readSplitArchive());
  const ended = atomic(() => {
    gameLog.archiveGameLog();
    incrementSplit();
  });
  if (!ended) throw new Error(`the end of ${split} ${year} was not saved`);
  if (split === "summer" && compact) compact(year + 1, atomic);
  const archiveNow = gameLog.readSplitArchive();
  const archiveKeys = Object.keys(archiveNow).join(", ");
  // Comasarea (STORAGE_COMPACTION §2): mărimea anului înainte și după, și cât ar câștiga codarea ca tuplu.
  const compacted = Object.entries(archiveNow).filter(([key]) => key.endsWith("-year") && !before.includes(`"${key}"`));
  for (const [key, entry] of compacted) {
    const old = JSON.parse(before) as Record<string, { year: number }>;
    const splitsSize = Object.values(old).filter((split) => split.year === entry.year).reduce((sum, split) => sum + JSON.stringify(split).length, 0);
    const yearSize = JSON.stringify(entry).length;
    const tuples = JSON.stringify({ ...entry, competitions: Object.fromEntries(Object.entries(entry.competitions).map(([k, c]) => [k, { ...c, players: Object.fromEntries(Object.entries(c.players).map(([id, p]) => [id, [p.teamSlug, p.role, p.stages.regular ?? 0, p.stages.playoff ?? 0]])) }])) }).length;
    console.log(`  ${key}: splits ${splitsSize} → year ${yearSize} (−${(100 - (yearSize / splitsSize) * 100).toFixed(0)}%); as tuples ${tuples} (−${(100 - (tuples / yearSize) * 100).toFixed(1)}% more)`);
  }
  const total = [...store].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
  console.log(`${split} ${year}: total ${(total / 1024).toFixed(0)} KB · archive [${archiveKeys}]`);
}
for (const key of ["rift-player-history", "rift-team-season-champions", "rift-player-mvp-stats"]) hash.update(`${key}=${store.get(key) ?? ""}`);
console.log(`\nmulti-split hash (${splits} splits): ${hash.digest("hex").slice(0, 16)} · ${((Date.now() - started) / 1000).toFixed(0)}s`);
const journal = (safeStorage as { getJournalStats?: () => { max: number } }).getJournalStats?.();
if (journal) console.log(`largest commit journal: ${journal.max} chars`);
