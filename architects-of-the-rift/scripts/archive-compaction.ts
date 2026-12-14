// STORAGE_COMPACTION §2 / §5.4 — comasarea arhivei pe ani, cu localStorage emulat.
//
//   npx tsx scripts/archive-compaction.ts
//
// O arhivă sintetică (2027 și 2028, câte trei split-uri, ligă + turnee, regular + playoff, jucători care își schimbă
// echipa). La trecerea în 2029, 2027 devine „2027-year”, iar 2028 rămâne pe split-uri. Verifică:
// - pe fiecare jucător, competiție și stage, totalurile din „2027-year” = suma celor 3 split-uri de dinainte (jocuri,
//   victorii, K/D/A, suma notelor, Game MVP; pe campion);
// - echipa și rolul sunt cele din ultimul split;
// - comasarea din nou nu schimbă nimic; trecerea în 2028 nu comasează nimic;
// - selectorul din Stats arată anul ca „2027 · Full year” (listStatSplits întoarce split null).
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

import {
  compactSplitArchive,
  getAllPlayerStatSummaries,
  listStatSplits,
  readSplitArchive,
  readStatSources,
  SPLIT_ARCHIVE_KEY,
  type ArchivedSplit,
  type SplitArchive,
  type StatSelection,
  type StatTuple,
} from "@/app/draft-engine/gameLogStorage";
import type { SplitName } from "@/app/utils/splitHistoryStorage";

let failures = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) {
    failures += 1;
    if (failures <= 20) console.error(`FAIL ${what}`);
  }
};

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const int = (max: number) => Math.floor(rand() * max);
const champions = Array.from({ length: 60 }, (_, i) => `champ${i}`);
const competitions = [
  { type: "league" as const, id: "lck" },
  { type: "league" as const, id: "lpl" },
  { type: "international" as const, id: "msi" },
  { type: "international" as const, id: "worlds" },
];
const tuple = (): StatTuple => {
  const games = 1 + int(6);
  return [games, int(games + 1), int(40), int(30), int(60), Math.round(rand() * games * 900) / 100, int(3)];
};

function makeSplit(year: number, split: SplitName): ArchivedSplit {
  const result: ArchivedSplit = { year, split, competitions: {} };
  for (const competition of competitions) {
    if (competition.id === "msi" && split !== "spring") continue;
    if (competition.id === "worlds" && split !== "summer") continue;
    const players: ArchivedSplit["competitions"][string]["players"] = {};
    for (let p = 0; p < 40; p += 1) {
      if (rand() < 0.15) continue; // nu joacă în split-ul ăsta
      const stages: Record<string, Record<string, StatTuple>> = {};
      for (const stage of ["regular", "playoff"]) {
        if (stage === "playoff" && rand() < 0.4) continue;
        stages[stage] = Object.fromEntries(Array.from({ length: 1 + int(5) }, () => [champions[int(champions.length)], tuple()]));
      }
      // Echipa se schimbă între split-uri pentru o parte din jucători.
      players[`player${p}`] = { teamSlug: `team${(p + (rand() < 0.2 ? int(5) : 0)) % 10}-${split}`, role: "mid", stages };
    }
    result.competitions[`${competition.type}:${competition.id}`] = { competition, players };
  }
  return result;
}

const splits: SplitName[] = ["winter", "spring", "summer"];
const archive: SplitArchive = {};
for (const year of [2027, 2028]) for (const split of splits) archive[`${year}-${split}`] = makeSplit(year, split);
store.set(SPLIT_ARCHIVE_KEY, JSON.stringify(archive));
const before = readStatSources(2029, "winter");

compactSplitArchive(2029);
const after = readStatSources(2029, "winter");
const keys = Object.keys(readSplitArchive()).sort();
check(JSON.stringify(keys) === JSON.stringify(["2027-year", "2028-spring", "2028-summer", "2028-winter"]), `archive keys: ${keys.join(", ")}`);
check(readSplitArchive()["2027-year"]?.split === null, "2027-year has split null");
for (const split of splits) check(JSON.stringify(after.archive[`2028-${split}`]) === JSON.stringify(archive[`2028-${split}`]), `2028 ${split} untouched`);

// Totalurile: pe fiecare competiție și stage (și „all”), suma celor 3 split-uri.
const sum = (selections: StatSelection[], sources: typeof before) => {
  const total = new Map<string, number[]>();
  for (const selection of selections) {
    for (const [playerId, summary] of getAllPlayerStatSummaries(sources, selection)) {
      for (const line of summary.champions) {
        const key = `${playerId}|${line.championId}`;
        const values = total.get(key) ?? [0, 0, 0, 0, 0, 0, 0];
        [line.games, line.wins, line.kills, line.deaths, line.assists, line.scoreSum, line.gameMvps].forEach((value, i) => (values[i] += value));
        total.set(key, values);
      }
    }
  }
  return total;
};
let compared = 0;
for (const competition of ["all", ...competitions.map((c) => `${c.type}:${c.id}`)]) {
  for (const stage of ["all", "regular", "playoff"] as const) {
    const expected = sum(splits.map((split) => ({ split: `2027-${split}`, competition, stage })), before);
    const actual = sum([{ split: "2027-year", competition, stage }], after);
    check(expected.size === actual.size, `${competition}/${stage}: ${actual.size} lines vs ${expected.size}`);
    for (const [key, values] of expected) {
      const got = actual.get(key);
      compared += 1;
      check(!!got && values.every((value, i) => Math.abs(value - got[i]) < 1e-6), `${competition}/${stage} ${key}: ${got?.join(",")} vs ${values.join(",")}`);
    }
  }
}

// Echipa și rolul: din ultimul split în care a jucat.
for (const [compKey, competition] of Object.entries(readSplitArchive()["2027-year"].competitions)) {
  for (const [playerId, player] of Object.entries(competition.players)) {
    const last = [...splits].reverse().find((split) => archive[`2027-${split}`].competitions[compKey]?.players[playerId]);
    check(player.teamSlug === archive[`2027-${last}`].competitions[compKey].players[playerId].teamSlug, `${compKey} ${playerId}: team from the last split`);
  }
}

// Idempotent; trecerea în 2028 nu comasează nimic.
const once = store.get(SPLIT_ARCHIVE_KEY);
compactSplitArchive(2029);
check(store.get(SPLIT_ARCHIVE_KEY) === once, "compacting again changes nothing");
store.set(SPLIT_ARCHIVE_KEY, JSON.stringify(archive));
compactSplitArchive(2028);
check(store.get(SPLIT_ARCHIVE_KEY) === JSON.stringify(archive), "entering 2028 keeps 2027 on splits");
store.set(SPLIT_ARCHIVE_KEY, once!);

// Selectorul.
const listed = listStatSplits(after).map((split) => `${split.key}:${split.split}`);
check(listed.join(" ") === "2028-summer:summer 2028-spring:spring 2028-winter:winter 2027-year:null", `stat splits: ${listed.join(" ")}`);

// Mărimea: 3 split-uri → un an; și cât ar câștiga codarea ca tuplu a jucătorului (§2, opțional).
const yearEntry = readSplitArchive()["2027-year"];
const splitsSize = splits.reduce((total, split) => total + JSON.stringify(archive[`2027-${split}`]).length, 0);
const asTuples = JSON.stringify({
  ...yearEntry,
  competitions: Object.fromEntries(
    Object.entries(yearEntry.competitions).map(([key, competition]) => [
      key,
      { ...competition, players: Object.fromEntries(Object.entries(competition.players).map(([id, p]) => [id, [p.teamSlug, p.role, p.stages.regular ?? 0, p.stages.playoff ?? 0]])) },
    ]),
  ),
}).length;
const yearSize = JSON.stringify(yearEntry).length;
console.log(`  2027: 3 splits ${splitsSize} chars → year ${yearSize} (−${(100 - (yearSize / splitsSize) * 100).toFixed(0)}%); as tuples ${asTuples} (−${(100 - (asTuples / yearSize) * 100).toFixed(1)}% more)`);
console.log(`  ${compared} player × champion totals compared`);

if (failures > 0) {
  console.error(`archive-compaction: ${failures} failure(s)`);
  process.exit(1);
}
console.log("archive-compaction: ok");
