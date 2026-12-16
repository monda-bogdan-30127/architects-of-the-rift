// PLAYTEST_1_FIXES §10.1 — premiile din joc (`rift-awards`), pe jucător.
//
// Un rând = un premiu al unui jucător: { playerId, award, league, year, split, team }. `league` e o competiție, ca în
// jurnalul de joc: { type: "league", id: "lck" } sau { type: "international", id: "worlds" }, ca premiile de la
// turnee (și cele reale din trecut, §10.3) să aibă același format. `split` = null la premiile pe an (Rookie of the
// Year) și la turnee. `team` = slug-ul echipei.
//
// Când se scriu (toate idempotente: același premiu nu se scrie de două ori):
//   - la finalul sezonului regulat: Season MVP, All-Pro 1st / 2nd / 3rd Team, Most Player of the Match;
//   - după Grand Final: Finals MVP (din Grand Final) și titlul de campion pe fiecare jucător al echipei;
//   - la finalul anului (după Summer): Rookie of the Year.
// Doar afișare (tab-ul AWARDS din Roster); nimic de aici nu intră în simulare.

import { players } from "@/app/data/players";
import type { Role } from "@/app/types/champion";
import type { Player, PlayerAward, PlayerAwardKind } from "@/app/types/player";
import { FIRST_SPLIT_YEAR, SPLIT_ORDER, type SplitName } from "@/app/utils/splitHistoryStorage";
import { awardRecordId } from "@/app/utils/journalOps";
import { safeSetItem, readStorageItem } from "@/app/utils/safeStorage";
import { getAllProByRole, getMostPlayerOfTheMatch, getRegularSeasonEntries, getSeasonMvp, rankAwardAggregates, type AwardAggregate } from "./awardsUtils";
import { getAllPlayerStatSummaries, readGameLog, readStatSources, splitKey, type Competition } from "./gameLogStorage";

const AWARDS_KEY = "rift-awards";

export type AwardKind = PlayerAwardKind;

/** Rândul din `rift-awards` (premiile reale din `players.ts` au același format, fără `playerId`). */
export type AwardRecord = PlayerAward & { playerId: string };

export const AWARD_LABELS: Record<AwardKind, string> = {
  champion: "Champion",
  season_mvp: "Regular Season MVP",
  finals_mvp: "Finals MVP",
  all_pro_1: "All-Pro 1st Team",
  all_pro_2: "All-Pro 2nd Team",
  all_pro_3: "All-Pro 3rd Team",
  most_potm: "Most Player of the Match",
  rookie_of_the_year: "Rookie of the Year",
};

const ALL_PRO: AwardKind[] = ["all_pro_1", "all_pro_2", "all_pro_3"];
const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];

// Identitatea premiului: aceeași în jurnalul de commit (appendRows nu adaugă de două ori).
const awardKey = awardRecordId;

export function readAwards(): AwardRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = readStorageItem(AWARDS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as AwardRecord[]).filter((entry) => entry && typeof entry.playerId === "string" && entry.league) : [];
  } catch {
    return [];
  }
}

/** Adaugă premiile care nu există deja. */
export function addAwards(entries: AwardRecord[]) {
  if (typeof window === "undefined" || entries.length === 0) return;
  const current = readAwards();
  const seen = new Set(current.map(awardKey));
  const fresh = entries.filter((entry) => !seen.has(awardKey(entry)));
  if (fresh.length === 0) return;
  safeSetItem(AWARDS_KEY, JSON.stringify([...current, ...fresh]));
}

const hasAward = (award: AwardKind, league: Competition, year: number, split: string | null) =>
  readAwards().some((entry) => entry.award === award && entry.league.type === league.type && entry.league.id === league.id && entry.year === year && (entry.split ?? null) === split);

/** Finalul sezonului regulat: Season MVP, All-Pro pe rol, Most Player of the Match. */
export function recordRegularSeasonAwards(league: Competition, year: number, split: SplitName) {
  if (hasAward("season_mvp", league, year, split) || hasAward("all_pro_1", league, year, split)) return;
  const entries: AwardRecord[] = [];
  const base = { league, year, split };
  const mvp = getSeasonMvp(league.id);
  if (mvp) entries.push({ ...base, playerId: mvp.playerId, award: "season_mvp", team: mvp.team });
  for (const role of ROLES) {
    getAllProByRole(role, league.id).forEach((entry, index) => entries.push({ ...base, playerId: entry.playerId, award: ALL_PRO[index], team: entry.team }));
  }
  const potm = getMostPlayerOfTheMatch(league.id);
  if (potm && potm.gameMvps > 0) entries.push({ ...base, playerId: potm.playerId, award: "most_potm", team: potm.team });
  addAwards(entries);
}

/**
 * După Grand Final: titlul pe fiecare jucător al echipei campioane (titularii din roster + oricine a jucat cel puțin un
 * joc pentru echipă în split, deci și rezervele care au intrat) și Finals MVP.
 */
export function recordSplitEndAwards(args: {
  league: Competition;
  year: number;
  split: SplitName;
  championTeamSlug: string;
  rosterPlayerIds: string[];
  finalsMvpPlayerId: string | null;
}) {
  const { league, year, split, championTeamSlug } = args;
  const current = splitKey(year, split);
  const played = readGameLog()
    .filter((row) => row.teamSlug === championTeamSlug && row.competition.id === league.id && splitKey(row.year, row.split) === current)
    .map((row) => row.playerId);
  const titleHolders = [...new Set([...args.rosterPlayerIds.filter(Boolean), ...played])];
  const base = { league, year, split, team: championTeamSlug };
  const entries: AwardRecord[] = titleHolders.map((playerId) => ({ ...base, playerId, award: "champion" }));
  if (args.finalsMvpPlayerId) entries.push({ ...base, playerId: args.finalsMvpPlayerId, award: "finals_mvp" });
  addAwards(entries);
}

/**
 * Rookie of the Year (la finalul anului, după Summer): eligibili jucătorii cu `debutYear` = anul sau anul anterior,
 * care n-au mai fost eligibili la un Rookie of the Year din joc. Primul an din joc e FIRST_SPLIT_YEAR, deci
 * anul de eligibilitate = max(debutYear, FIRST_SPLIT_YEAR), dacă debutYear ≥ FIRST_SPLIT_YEAR − 1.
 * Clasamentul: scorul de premiu pe toate cele trei sezoane regulate ale anului, în ligă.
 */
function getRookieEligibilityYear(debutYear: number | undefined): number | null {
  if (typeof debutYear !== "number" || debutYear < FIRST_SPLIT_YEAR - 1) return null;
  return Math.max(debutYear, FIRST_SPLIT_YEAR);
}

const ROOKIE_MIN_GAMES = 6;

/** Eligibil la Rookie of the Year din joc în `year`: debutul potrivit și fără un Rookie of the Year real înainte (§10.3). */
function isRookieEligible(player: Pick<Player, "debutYear" | "awards">, year: number) {
  if (getRookieEligibilityYear(player.debutYear) !== year) return false;
  return !(player.awards ?? []).some((award) => award.award === "rookie_of_the_year" && award.year < year);
}

export function recordRookieOfTheYear(league: Competition, year: number) {
  if (hasAward("rookie_of_the_year", league, year, null)) return;
  const eligible = new Set(players.filter((player) => isRookieEligible(player, year)).map((player) => player.id));
  if (eligible.size === 0) return;

  const sources = readStatSources(year, "summer");
  const totals = new Map<string, AwardAggregate>();
  for (const split of SPLIT_ORDER) {
    const summaries = getAllPlayerStatSummaries(sources, { split: splitKey(year, split), competition: `${league.type}:${league.id}`, stage: "regular" });
    for (const [playerId, summary] of summaries) {
      if (!eligible.has(playerId)) continue;
      const entry = totals.get(playerId) ?? { playerId, team: "", role: "", games: 0, wins: 0, scoreSum: 0, kills: 0, deaths: 0, assists: 0, gameMvps: 0 };
      entry.games += summary.games;
      entry.wins += summary.wins;
      entry.scoreSum += summary.scoreSum;
      entry.kills += summary.kda?.kills ?? 0;
      entry.deaths += summary.kda?.deaths ?? 0;
      entry.assists += summary.kda?.assists ?? 0;
      entry.gameMvps += summary.gameMvps;
      totals.set(playerId, entry);
    }
  }
  // Echipa și rolul: din ultimul split jucat în an (arhivă sau jurnal).
  for (const entry of totals.values()) {
    for (const split of [...SPLIT_ORDER].reverse()) {
      const archived = sources.archive[splitKey(year, split)]?.competitions[`${league.type}:${league.id}`]?.players[entry.playerId];
      if (archived) {
        entry.team = archived.teamSlug;
        entry.role = archived.role;
        break;
      }
    }
    if (!entry.team) {
      const row = [...sources.log].reverse().find((r) => r.playerId === entry.playerId);
      entry.team = row?.teamSlug ?? players.find((p) => p.id === entry.playerId)?.teamId ?? "";
    }
  }
  const winner = rankAwardAggregates([...totals.values()], ROOKIE_MIN_GAMES)[0];
  if (!winner) return;
  addAwards([{ playerId: winner.playerId, award: "rookie_of_the_year", league, year, split: null, team: winner.team }]);
}

/** Un premiat din dialogul de sezon regulat, cu cifrele lui din sezonul regulat (PLAYTEST_2 C2). */
export type SeasonAwardee = {
  playerId: string;
  name: string;
  team: string;
  role: Role;
  avgScore: number;
  gameMvps: number;
  /** Procente (0–100). */
  winRate: number;
};

export type RegularSeasonAwards = {
  mvp: SeasonAwardee | null;
  /** Pe rol: echipele 1–3 (null dacă nu s-a dat). */
  allPro: Record<Role, (SeasonAwardee | null)[]>;
  mostPotm: SeasonAwardee | null;
};

/**
 * Premiile de sezon regulat ale unui split (dialogul de la finalul sezonului). Premiile vin din rift-awards; cifrele,
 * din jurnalul sezonului regulat curent (dialogul apare chiar la finalul lui).
 */
export function getRegularSeasonAwards(league: Competition, year: number, split: SplitName): RegularSeasonAwards {
  const inSplit = readAwards().filter((entry) => entry.league.id === league.id && entry.year === year && entry.split === split);
  const stats = new Map(getRegularSeasonEntries(league.id).map((entry) => [entry.playerId, entry]));
  const awardee = (record: AwardRecord | undefined): SeasonAwardee | null => {
    if (!record) return null;
    const player = players.find((p) => p.id === record.playerId);
    const entry = stats.get(record.playerId);
    return {
      playerId: record.playerId,
      name: player?.name ?? record.playerId,
      team: record.team ?? entry?.team ?? player?.teamId ?? "",
      role: ((entry?.role ?? player?.role ?? "top") as Role),
      avgScore: entry?.avgScore ?? 0,
      gameMvps: entry?.gameMvps ?? 0,
      winRate: entry?.winRate ?? 0,
    };
  };
  // All-Pro: scrise pe rol, în ordine (ROLES × 1st / 2nd / 3rd); rolul vine din sezonul jucat.
  const allPro = Object.fromEntries(ROLES.map((role) => [role, [null, null, null]])) as Record<Role, (SeasonAwardee | null)[]>;
  ALL_PRO.forEach((kind, rank) => {
    for (const record of inSplit.filter((entry) => entry.award === kind)) {
      const person = awardee(record);
      if (person && allPro[person.role] && !allPro[person.role][rank]) allPro[person.role][rank] = person;
    }
  });
  return {
    mvp: awardee(inSplit.find((entry) => entry.award === "season_mvp")),
    allPro,
    mostPotm: awardee(inSplit.find((entry) => entry.award === "most_potm")),
  };
}
