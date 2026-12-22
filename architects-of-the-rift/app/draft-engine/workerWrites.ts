// INTERNATIONALS §3.2 (decizia B) — scrierile simulării celorlalte ligi, de la worker la firul principal.
//
// Worker-ul rulează codul de simulare neschimbat peste un localStorage în memorie, umplut cu o copie a cheilor de mai
// jos (WORKER_SNAPSHOT_KEYS). După câteva serii, `WorkerWriteTracker` compară store-urile cu starea de la ultima
// trimitere și întoarce doar ce s-a schimbat, pe entitate (lista albă WORKER_WRITE_KEYS). Firul principal aplică
// scrierile cu `applyWorkerWrites`, după ce verifică că nicio entitate nu e din liga userului.

import { getTeams, splitSeriesTeamSlugs } from "@/app/data/teamRegistry";
import type { Role } from "@/app/types/champion";
import type { DraftSave, SeriesResult } from "./draftTypes";
import { readPlayerHistoryStore, writePlayerHistoryStore } from "./playerHistoryStorage";
import type { PlayerHistoryRecord } from "./playerHistoryTypes";
import { mergeTeamSeasonRecords, readTeamSeasonStore, type TeamSeasonRecord } from "./teamSeasonStorage";
import { getAllMvpStats, mergeMvpRecords, type MvpRecord } from "./mvpStorage";
import { beginGameLogBatch, flushGameLogBatch, readGameLog, recordGameLogRows, type GameLogRow } from "./gameLogStorage";
import { addAwards, readAwards, type AwardRecord } from "./awardsStorage";
import { readStorageItem, runAtomically, safeSetItem } from "@/app/utils/safeStorage";
import { invalidateStorageCache } from "@/app/utils/storageCache";

export const SERIES_STATE_KEY = "rift-series-state";

/** Ce citește simularea unei serii AI vs AI și premiile ligii (nimic altceva nu se copiază în worker). */
export const WORKER_SNAPSHOT_KEYS = [
  "rift-draft-save",
  "rift-current-split",
  SERIES_STATE_KEY,
  "rift-player-history",
  "rift-team-season-champions",
  "rift-player-mvp-stats",
  "rift-series-mvp-progress",
  "rift-game-log",
  "rift-awards",
] as const;

/** Lista albă: singurele chei ale căror scrieri se copiază înapoi. */
const WORKER_WRITE_KEYS = [
  "rift-game-log",
  "rift-awards",
  "rift-player-history",
  "rift-team-season-champions",
  "rift-player-mvp-stats",
  SERIES_STATE_KEY,
] as const;

export type WorkerWrites = {
  /** Indexul split-ului (1 = Winter 2027) în care au fost simulate seriile: scrierile vechi se aruncă. */
  splitIndex: number;
  seriesState: Record<string, SeriesResult>;
  gameLogRows: GameLogRow[];
  awards: AwardRecord[];
  playerHistory: Record<string, PlayerHistoryRecord>;
  teamSeason: Record<string, TeamSeasonRecord>;
  mvpStats: Record<string, MvpRecord>;
};

type RawStore = Map<string, string>;

const stringifyEntries = (store: Record<string, unknown>) =>
  new Map(Object.entries(store).map(([id, value]) => [id, JSON.stringify(value)]));

/** Doar în worker: ce s-a scris de la ultima trimitere. */
export class WorkerWriteTracker {
  private raw = new Map<string, string>();
  private series = new Set<string>();
  private gameLogLength = 0;
  private awardsLength = 0;
  private history = new Map<string, string>();
  private teamSeason = new Map<string, string>();
  private mvp = new Map<string, string>();
  private warned = new Set<string>();

  constructor(private readonly store: RawStore, private readonly splitIndex: number) {
    this.rebase();
  }

  private readSeriesState(): Record<string, SeriesResult> {
    try {
      return JSON.parse(this.store.get(SERIES_STATE_KEY) ?? "{}") as Record<string, SeriesResult>;
    } catch {
      return {};
    }
  }

  private rebase() {
    this.raw = new Map(this.store);
    this.series = new Set(Object.keys(this.readSeriesState()));
    this.gameLogLength = readGameLog().length;
    this.awardsLength = readAwards().length;
    this.history = stringifyEntries(readPlayerHistoryStore());
    this.teamSeason = stringifyEntries(readTeamSeasonStore());
    this.mvp = stringifyEntries(Object.fromEntries(getAllMvpStats()));
  }

  /** Scrierile de la ultima trimitere; cheile din afara listei albe → console.warn (o dată pe cheie). */
  collect(): WorkerWrites {
    const changedKeys = new Set<string>();
    for (const key of new Set([...this.raw.keys(), ...this.store.keys()])) {
      if (this.raw.get(key) !== this.store.get(key)) changedKeys.add(key);
    }
    for (const key of changedKeys) {
      if ((WORKER_WRITE_KEYS as readonly string[]).includes(key) || this.warned.has(key)) continue;
      this.warned.add(key);
      console.warn(`[other leagues] the worker wrote "${key}", which is not copied back`);
    }

    const seriesState = Object.fromEntries(Object.entries(this.readSeriesState()).filter(([id]) => !this.series.has(id)));
    const changed = <T>(current: Record<string, T>, base: Map<string, string>) =>
      Object.fromEntries(Object.entries(current).filter(([id, value]) => base.get(id) !== JSON.stringify(value)));
    const writes: WorkerWrites = {
      splitIndex: this.splitIndex,
      seriesState,
      gameLogRows: changedKeys.has("rift-game-log") ? readGameLog().slice(this.gameLogLength) : [],
      awards: changedKeys.has("rift-awards") ? readAwards().slice(this.awardsLength) : [],
      playerHistory: changedKeys.has("rift-player-history") ? changed(readPlayerHistoryStore(), this.history) : {},
      teamSeason: changedKeys.has("rift-team-season-champions") ? changed(readTeamSeasonStore(), this.teamSeason) : {},
      mvpStats: changedKeys.has("rift-player-mvp-stats") ? changed(Object.fromEntries(getAllMvpStats()), this.mvp) : {},
    };
    this.rebase();
    return writes;
  }
}

// ─── Firul principal ─────────────────────────────────────────────────────────

/** Liga fiecărui jucător și a fiecărei echipe, din salvare (rosterele după draftul de la început). */
export function buildLeagueOwnership(save: DraftSave | null) {
  const teamRegion = new Map(getTeams().map((team) => [team.slug, team.region.toLowerCase()]));
  const teamsById = new Map(getTeams().map((team) => [team.id, team]));
  const playerRegion = new Map<string, string>();
  const playerTeam = new Map<string, string>();
  for (const [teamId, roster] of Object.entries(save?.updatedTeamRosters ?? {})) {
    const team = teamsById.get(teamId);
    if (!team) continue;
    for (const playerId of Object.values(roster as Record<Role, string>)) {
      if (!playerId) continue;
      playerRegion.set(playerId, team.region.toLowerCase());
      playerTeam.set(playerId, team.slug);
    }
  }
  return { teamRegion, playerRegion, playerTeam };
}

export type LeagueOwnership = ReturnType<typeof buildLeagueOwnership>;

/**
 * Ce are voie să scrie worker-ul: celelalte ligi (tot ce nu e din liga userului) sau un turneu internațional (seriile
 * turneului și tot ce nu e al echipei userului; userul nu joacă în timpul simulării, deci nimic nu se suprapune).
 */
export type WorkerScope =
  | { kind: "leagues"; userRegion: string }
  | { kind: "international"; competitionId: string; seriesPrefix: string; userTeamSlug: string };

/**
 * Aplică scrierile worker-ului (în ordinea cozii). O entitate din afara scope-ului (liga userului, echipa userului sau
 * fără ligă cunoscută) e o eroare: în dezvoltare aruncă, în producție e ignorată, cu console.warn. Întoarce numărul de
 * serii aplicate, sau null dacă nu s-a salvat nimic (STORAGE_SAFETY §2: tot lotul într-un singur commit; memoria plină).
 */
export function applyWorkerWrites(writes: WorkerWrites, scope: WorkerScope, ownership: LeagueOwnership): number | null {
  const reject = (what: string) => {
    const message =
      scope.kind === "leagues"
        ? `[other leagues] the worker touched ${what}, which belongs to the user's league or none`
        : `[international] the worker touched ${what}, which belongs to the user's team or is outside the tournament`;
    if (process.env.NODE_ENV !== "production") throw new Error(message);
    console.warn(message);
    return false;
  };
  const own = scope.kind === "leagues" ? scope.userRegion.toLowerCase() : "";
  const userTeam = scope.kind === "international" ? scope.userTeamSlug : "";
  const leagueOk = (region: string | undefined, what: string) => (region && region !== own ? true : reject(`${what} (${region ?? "unknown league"})`));
  const teamOk = (teamSlug: string | undefined, what: string) => (teamSlug && teamSlug !== userTeam ? true : reject(`${what} (${teamSlug ?? "no team"})`));
  // În turneu, un jucător fără echipă în salvare (liber de contract) nu are cum să joace: tot o eroare.
  const allowedSeries = (id: string) => {
    if (scope.kind === "leagues") return leagueOk(id.split("-")[0], `series ${id}`);
    const slugs = splitSeriesTeamSlugs(id); // GAME_SETUP §6.2: și `custom-team`
    const { leftTeamSlug, rightTeamSlug } = { leftTeamSlug: slugs?.left, rightTeamSlug: slugs?.right };
    return id.startsWith(scope.seriesPrefix) && leftTeamSlug !== userTeam && rightTeamSlug !== userTeam ? true : reject(`series ${id}`);
  };
  const allowedPlayer = (id: string, kind: string) =>
    scope.kind === "leagues" ? leagueOk(ownership.playerRegion.get(id), `${kind} ${id}`) : teamOk(ownership.playerTeam.get(id), `${kind} ${id}`);
  const allowedTeam = (id: string, kind: string) =>
    scope.kind === "leagues" ? leagueOk(ownership.teamRegion.get(id), `${kind} ${id}`) : teamOk(ownership.teamRegion.has(id) ? id : undefined, `${kind} ${id}`);
  const pick = <T>(entries: Record<string, T>, allowed: (id: string) => boolean) =>
    Object.fromEntries(Object.entries(entries).filter(([id]) => allowed(id)));

  const seriesState = pick(writes.seriesState, allowedSeries);
  const playerHistory = pick(writes.playerHistory, (id) => allowedPlayer(id, "player history"));
  const teamSeason = pick(writes.teamSeason, (id) => allowedTeam(id, "team season"));
  const mvpStats = pick(writes.mvpStats, (id) => allowedPlayer(id, "MVP stats"));
  const gameLogRows = writes.gameLogRows.filter((row) =>
    scope.kind === "leagues"
      ? leagueOk(row.competition.type === "league" ? row.competition.id : undefined, `game log row ${row.seriesId}`)
      : row.competition.type === "international" && row.competition.id === scope.competitionId
        ? teamOk(row.teamSlug, `game log row ${row.seriesId}`)
        : reject(`game log row ${row.seriesId}`),
  );
  // Premiile turneului le scrie firul principal (§5.4), deci în turneu worker-ul nu scrie niciunul.
  const awards = writes.awards.filter((award) =>
    scope.kind === "leagues"
      ? leagueOk(award.league.type === "league" ? award.league.id : undefined, `award ${award.award} ${award.playerId}`)
      : reject(`award ${award.award} ${award.playerId}`),
  );

  const saved = runAtomically(() => {
    if (Object.keys(playerHistory).length > 0) {
      writePlayerHistoryStore({ ...readPlayerHistoryStore(), ...playerHistory });
    }
    mergeTeamSeasonRecords(teamSeason);
    mergeMvpRecords(mvpStats);
    if (gameLogRows.length > 0) {
      beginGameLogBatch();
      try {
        recordGameLogRows(gameLogRows);
      } finally {
        flushGameLogBatch();
      }
    }
    addAwards(awards);
    if (Object.keys(seriesState).length > 0) {
      let current: Record<string, SeriesResult> = {};
      try {
        current = JSON.parse(readStorageItem(SERIES_STATE_KEY) ?? "{}");
      } catch {
        current = {};
      }
      safeSetItem(SERIES_STATE_KEY, JSON.stringify({ ...current, ...seriesState }));
    }
  });
  invalidateStorageCache();
  return saved ? Object.keys(seriesState).length : null;
}
