// SPIRIT_VOLATILITY §10.3 — determinismul Spirit-ului: aceeași serie, jucată din nou din aceeași stare salvată (ca la o
// reîncărcare), dă exact aceleași evenimente și aceeași stare (slump, oboseală, contoare). La fel discuția (TALK).
// Rulează în `npm test`. Șansa de slump e mărită aici, ca zarurile slump-ului să fie atinse în câteva serii.
//
//   npx tsx scripts/spirit-determinism.ts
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

import { teams } from "@/app/data/teams";
import { getLeagueFormat } from "@/app/data/leagueFormats";
import { buildRoundRobinSchedule, getSeriesMeta } from "@/app/utils/leagueBracket";
import { createInitialSeries } from "@/app/draft-engine/draftEngine";
import { simulateAiVsAiSeries } from "@/app/draft-engine/aiSeriesSimulator";
import { DRAFT_THINKING_CONFIG } from "@/app/draft-engine/draftThinkingConfig";
import { readSpiritStore } from "@/app/draft-engine/playerSpiritStorage";
import { talkToPlayer } from "@/app/draft-engine/playerSpiritTalk";
import { makeSave } from "./draftHarness";

const TEAM = "geng";
const base = makeSave();
const team = teams.find((entry) => entry.slug === TEAM)!;
const roster = base.updatedTeamRosters[team.id] as Record<string, string>;
const save = { ...base, region: "lck", controlledTeamSlug: TEAM, roster };
store.set("rift-draft-save", JSON.stringify(save));
(DRAFT_THINKING_CONFIG.spirit.slump as { baseChance: number }).baseChance = 0.05;

/** Starea Spirit-ului fără momentele scrierii (timestamp-urile nu fac parte din rezultat). */
function spiritState(): string {
  const spirit = readSpiritStore();
  return JSON.stringify({ ...spirit, lastUpdatedAt: 0, history: spirit.history.map((event) => ({ ...event, timestamp: 0 })) });
}

const playSeries = (id: string, definition: Parameters<typeof getSeriesMeta>[0]) =>
  simulateAiVsAiSeries(createInitialSeries(id, "__none__", getSeriesMeta(definition)), save);

const schedule = buildRoundRobinSchedule("lck", getLeagueFormat("lck", "current").regularSeason.legs).filter(
  (series) => series.leftTeamSlug === TEAM || series.rightTeamSlug === TEAM,
);
let checked = 0;
let slumps = 0;
const failures: string[] = [];
for (const series of schedule) {
  const before = new Map(store);
  playSeries(series.id, series);
  const first = spiritState();
  // „Reîncărcarea”: aceeași stare de dinainte, aceeași serie.
  store.clear();
  for (const [key, value] of before) store.set(key, value);
  playSeries(series.id, series);
  const second = spiritState();
  checked += 1;
  if (first !== second) failures.push(series.id);
  slumps += readSpiritStore().history.filter((event) => event.seriesId === series.id && event.reason === "mental_slump").length;
}

// TALK: aceeași stare, aceeași discuție → același rezultat.
const talker = Object.values(roster)[0];
const beforeTalk = new Map(store);
talkToPlayer(talker);
const talkFirst = spiritState();
store.clear();
for (const [key, value] of beforeTalk) store.set(key, value);
talkToPlayer(talker);
if (spiritState() !== talkFirst) failures.push(`talk ${talker}`);

if (failures.length) {
  console.error(`spirit-determinism: ${failures.length} differ: ${failures.join(", ")}`);
  process.exitCode = 1;
} else {
  console.log(`spirit-determinism: ok (${checked} series replayed, ${slumps} slumps, 1 talk)`);
}
