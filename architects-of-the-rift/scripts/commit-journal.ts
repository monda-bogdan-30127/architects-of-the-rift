// STORAGE_COMPACTION §1 / §5.3 — jurnalul de commit pe diferențe, cu localStorage emulat.
//
//   npx tsx scripts/commit-journal.ts
//
// 1. Fiecare operație (mergeEntities pe istoric, sezonul pe echipă, MVP, serii; appendRows pe jurnalul de joc și
//    premii; set; remove), aplicată pe valoarea veche și pe cea nouă, dă valoarea nouă; e mai scurtă decât valoarea.
// 2. Un commit oprit după prima cheie: recuperarea (într-un proces nou, ca o pagină redeschisă) dă exact starea finală.
// 3. Un commit oprit după ce jurnalul de joc s-a scris: reaplicarea nu dublează rândurile. La fel cu jumătate din rânduri
//    deja în storage.
import { spawnSync } from "child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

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

import { applyJournalOp, buildJournalOp } from "@/app/utils/journalOps";
import { COMMIT_JOURNAL_KEY, readStorageItem, writeAtomically } from "@/app/utils/safeStorage";
import { encodeLog, type GameLogRow } from "@/app/draft-engine/gameLogCodec";
import { serializePlayerHistoryStore } from "@/app/draft-engine/playerHistoryCodec";
import type { PlayerHistoryStore } from "@/app/draft-engine/playerHistoryTypes";
import type { AwardRecord } from "@/app/draft-engine/awardsStorage";

let failures = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) {
    failures += 1;
    console.error(`FAIL ${what}`);
  }
};

// ─── Recuperarea, în procesul al doilea ──────────────────────────────────────
if (process.argv[2] === "--recover") {
  const file = process.argv[3];
  for (const [key, value] of Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, string>)) store.set(key, value);
  readStorageItem("rift-current-split"); // prima citire aplică jurnalul
  writeFileSync(file, JSON.stringify(Object.fromEntries(store)));
  process.exit(0);
}

// ─── Date sintetice (deterministe) ───────────────────────────────────────────
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
const champions = Array.from({ length: 160 }, (_, i) => `champ${i}`);
const playerIds = Array.from({ length: 300 }, (_, i) => `player${i}`);
const line = () => ({
  games: 1 + Math.floor(rand() * 20),
  wins: Math.floor(rand() * 10),
  scoreSum: rand() * 100,
  recentScores: Array.from({ length: 5 }, () => Math.round(rand() * 1000) / 100),
  recentResults: Array.from({ length: 5 }, () => (rand() < 0.5 ? 1 : 0)),
  lastUpdatedAt: Math.floor(rand() * 1e9),
});

function history(): PlayerHistoryStore {
  const result: PlayerHistoryStore = {};
  for (const id of playerIds) {
    const record = { champions: {} as Record<string, ReturnType<typeof line>>, matchups: {} as Record<string, ReturnType<typeof line>> };
    for (let i = 0; i < 12; i += 1) record.champions[pick(champions)] = line();
    for (let i = 0; i < 30; i += 1) record.matchups[`${pick(champions)}__vs__${pick(champions)}`] = line();
    result[id] = record;
  }
  return result;
}

function gameRow(series: number, game: number, player: number): GameLogRow {
  return {
    playerId: playerIds[player],
    teamSlug: `team${player % 20}`,
    role: "mid",
    championId: pick(champions),
    opponentTeamSlug: `team${(player + 1) % 20}`,
    side: "blue",
    kills: Math.floor(rand() * 10),
    deaths: Math.floor(rand() * 10),
    assists: Math.floor(rand() * 10),
    score: Math.round(rand() * 1000) / 100,
    result: rand() < 0.5 ? "win" : "loss",
    isGameMvp: false,
    competition: { type: "league", id: "lpl" },
    stage: "regular",
    seriesId: `lpl-r1-s${series}`,
    gameNumber: game,
    year: 2027,
    split: "winter",
  };
}

const award = (i: number): AwardRecord =>
  ({ playerId: playerIds[i], award: "all_pro_1", league: { type: "league", id: "lpl" }, year: 2027, split: "winter", team: "x" }) as unknown as AwardRecord;

// Starea veche și batch-ul (5 serii: ~12 jucători × 2 linii pe joc, rânduri noi, premii, serii, sezon pe echipă).
const oldHistory = history();
const newHistory: PlayerHistoryStore = JSON.parse(JSON.stringify(oldHistory));
for (let i = 0; i < 40; i += 1) {
  const record = newHistory[pick(playerIds)];
  record.champions[pick(champions)] = line();
  record.matchups[`${pick(champions)}__vs__${pick(champions)}`] = line();
}
newHistory["rookie-new"] = { champions: { champ1: line() }, matchups: {} };
const oldRows = Array.from({ length: 2000 }, (_, i) => gameRow(Math.floor(i / 30), 1 + (Math.floor(i / 10) % 3), i % 10));
const newRows = [...oldRows, ...Array.from({ length: 150 }, (_, i) => gameRow(500 + Math.floor(i / 30), 1 + (Math.floor(i / 10) % 3), i % 10))];
const teamSeason = (games: number) =>
  Object.fromEntries(Array.from({ length: 40 }, (_, t) => [`team${t}`, { games, wins: 1, champions: Object.fromEntries(champions.slice(0, 40).map((c) => [c, { games: t, wins: 1, byRole: { mid: 1 }, recentResults: [1, 0] }])), identities: { balanced: { games: t, wins: 1 } } }]));
const newTeamSeason = teamSeason(10);
newTeamSeason.team3.games = 11;
newTeamSeason.team3.champions.champ5 = { games: 99, wins: 9, byRole: { mid: 1 }, recentResults: [1, 1] };
newTeamSeason.team7.champions.champ150 = { games: 1, wins: 1, byRole: { mid: 1 }, recentResults: [1] };
const series = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`lpl-r1-s${i}`, { winnerTeamSlug: "a", leftWins: 2, rightWins: 1 }]));

const archiveOf = (keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, { year: Number(key.slice(0, 4)), split: key.endsWith("-year") ? null : key.slice(5), competitions: Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`league:l${i}`, { players: Object.fromEntries(playerIds.slice(0, 50).map((id) => [id, { teamSlug: "t", role: "mid", stages: { regular: { [champions[(key.length * 7 + id.length) % champions.length]]: [3, 2, 10, 5, 20, 21.5, 1] } } }])) }])) }]));
const pairs: [string, string | null, string | null, string][] = [
  ["rift-player-history", serializePlayerHistoryStore(oldHistory), serializePlayerHistoryStore(newHistory), "mergeEntities"],
  ["rift-team-season-champions", JSON.stringify(teamSeason(10)), JSON.stringify(newTeamSeason), "mergeEntities"],
  ["rift-series-state", JSON.stringify(series(100)), JSON.stringify(series(105)), "mergeEntities"],
  ["rift-game-log", JSON.stringify(encodeLog(oldRows)), JSON.stringify(encodeLog(newRows)), "appendRows"],
  ["rift-awards", JSON.stringify(Array.from({ length: 200 }, (_, i) => award(i % 300))), JSON.stringify(Array.from({ length: 215 }, (_, i) => award(i % 300))), "appendRows"],
  // Arhiva: un split nou (sfârșitul split-ului) și comasarea unui an (3 split-uri șterse, anul adăugat).
  ["rift-split-archive", JSON.stringify(archiveOf(["2027-winter", "2027-spring"])), JSON.stringify(archiveOf(["2027-winter", "2027-spring", "2027-summer"])), "mergeEntities"],
  ["rift-split-archive", JSON.stringify(archiveOf(["2027-winter", "2027-spring", "2027-summer", "2028-winter"])), JSON.stringify(archiveOf(["2028-winter", "2027-year"])), "mergeEntities"],
  ["rift-season-phase", JSON.stringify({ phase: "split" }), JSON.stringify({ phase: "results" }), "set"],
  // O cheie nouă și mică: `set` e mai scurt.
  ["rift-player-history", null, serializePlayerHistoryStore({ p1: { champions: { champ1: line() }, matchups: {} } }), "set"],
  ["rift-game-log", JSON.stringify(encodeLog(oldRows)), JSON.stringify(encodeLog([])), "set"],
];

// 1. Operațiile.
for (const [key, before, after, expected] of pairs) {
  const started = performance.now();
  const op = buildJournalOp(key, before, after);
  const ms = performance.now() - started;
  check(op.op === expected, `${key}: expected ${expected}, got ${op.op}`);
  check(applyJournalOp(before, op) === after, `${key} (${op.op}): applied to the old value`);
  check(applyJournalOp(after, op) === after, `${key} (${op.op}): applied again`);
  const size = JSON.stringify(op).length;
  // Arhiva de test are 3–4 split-uri, unul nou: operația e o treime până la jumătate din ea.
  if (op.op !== "set") check(size < (after?.length ?? 0) / (key === "rift-split-archive" ? 1.5 : 3), `${key}: op ${size} vs value ${after?.length}`);
  console.log(`  ${key.padEnd(28)} ${op.op.padEnd(14)} op ${String(size).padStart(7)} · value ${String(after?.length ?? 0).padStart(7)} · ${ms.toFixed(0)} ms`);
}
check(buildJournalOp("rift-awards", "[]", null).op === "remove", "remove");

// 3b. appendRows cu jumătate din rânduri deja în storage.
{
  const op = buildJournalOp("rift-game-log", JSON.stringify(encodeLog(oldRows)), JSON.stringify(encodeLog(newRows)));
  const half = JSON.stringify(encodeLog(newRows.slice(0, oldRows.length + 75)));
  check(applyJournalOp(half, op) === JSON.stringify(encodeLog(newRows)), "appendRows over half of the new rows: each row once");
}

// 2. și 3. Commit oprit + recuperare într-un proces nou.
function interrupted(abortAfter: number, label: string) {
  store.clear();
  for (const [key, before] of pairs.slice(0, 6)) if (before !== null) store.set(key, before);
  const after = Object.fromEntries(pairs.slice(0, 6).map(([key, , value]) => [key, value]));
  (globalThis as { __RIFT_ABORT_ATOMIC_AFTER__?: number }).__RIFT_ABORT_ATOMIC_AFTER__ = abortAfter;
  let stopped = false;
  try {
    writeAtomically(after);
  } catch {
    stopped = true;
  }
  delete (globalThis as { __RIFT_ABORT_ATOMIC_AFTER__?: number }).__RIFT_ABORT_ATOMIC_AFTER__;
  check(stopped && store.has(COMMIT_JOURNAL_KEY), `${label}: the commit stopped with the journal in place`);
  const journalSize = store.get(COMMIT_JOURNAL_KEY)?.length ?? 0;
  const applied = Object.entries(after).filter(([key, value]) => store.get(key) === value).length;
  const file = join(mkdtempSync(join(tmpdir(), "rift-journal-")), "store.json");
  writeFileSync(file, JSON.stringify(Object.fromEntries(store)));
  const child = spawnSync(process.execPath, [...process.execArgv, process.argv[1], "--recover", file], { encoding: "utf8" });
  check(child.status === 0, `${label}: recovery process (${child.stderr.slice(0, 300)})`);
  const recovered = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  check(!(COMMIT_JOURNAL_KEY in recovered), `${label}: the journal is gone`);
  for (const [key, value] of Object.entries(after)) check(recovered[key] === value, `${label}: ${key} recovered exactly`);
  console.log(`  ${label}: journal ${journalSize} chars, ${applied}/${Object.keys(after).length} keys applied before the stop → all recovered`);
}
interrupted(1, "stopped after the first key");
// Cheile se aplică întâi cele care eliberează spațiu; jurnalul de joc crește cel mai mult, deci e ultimul: oprirea
// după toate cheile minus una lasă jurnalul de joc ca ultimă cheie (n-a ajuns), iar după toate, totul e scris și
// jurnalul încă există (reaplicarea peste valorile noi).
interrupted(5, "stopped before the last key");
interrupted(6, "stopped after every key (game log written, journal still there)");

if (failures > 0) {
  console.error(`commit-journal: ${failures} failure(s)`);
  process.exit(1);
}
console.log("commit-journal: ok");
