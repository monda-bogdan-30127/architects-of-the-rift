// INTERNATIONALS §5.5 — starea turneelor în salvare:
//   - `rift-season-phase`: "split" sau { international, year, step } (pasul din flux, ca reîncărcarea să reia de unde
//     a rămas: dialogul de calificare, ecranul „Preparing”, turneul, simularea restului, dialogul de rezultate);
//   - `rift-international-<id>-<year>`: echipele calificate, seed-urile, tragerile la sorți (InternationalState) și, la
//     final, rezultatul (campioana, finalista, locurile, clasamentul regiunilor, Finals MVP). Clasamentele regiunilor
//     de la First Stand și MSI rămân aici, pe an, pentru MSI și Worlds.
// Rezultatele seriilor stau în `rift-series-state`, ca la ligi. Fără React (worker-ul citește tot de aici).

import { getLeagueFormat, type SplitFormatMode } from "@/app/data/leagueFormats";
import {
  INTERNATIONAL_AFTER_SPLIT,
  INTERNATIONAL_REGIONS,
  type InternationalId,
  type InternationalRegion,
} from "@/app/data/internationalFormats";
import { teams } from "@/app/data/teams";
import { buildRoundRobinSchedule, buildStandings, resolveBracket, type SeriesState } from "./leagueBracket";
import {
  createFirstStand,
  createMsi,
  createWorlds,
  getLeaguePlacings,
  regionQualifiers,
  resolveInternational,
  type InternationalState,
  type InternationalView,
  type LeaguePlacings,
  type MsiOutcome,
  type Placement,
  type QualifiedTeam,
} from "./internationalBracket";
import type { CurrentSplit } from "./splitHistoryStorage";
import { afterCommit, readStorageItem, safeSetItem } from "./safeStorage";
import { readGameLog, splitKey } from "@/app/draft-engine/gameLogStorage";
import { addAwards, type AwardRecord } from "@/app/draft-engine/awardsStorage";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import { players } from "@/app/data/players";

export const SEASON_PHASE_KEY = "rift-season-phase";
export const SEASON_PHASE_EVENT = "rift-season-phase-updated";

/**
 * Pașii după finala split-ului: dialogul de calificare → „Preparing” (celelalte ligi, tragerea la sorți) → turneul
 * (userul calificat) sau simularea lui (necalificat / eliminat) → dialogul de rezultate.
 */
export type InternationalStep = "qualification" | "preparing" | "playing" | "simulating" | "results";
export type InternationalPhase = { international: InternationalId; year: number; step: InternationalStep };
export type SeasonPhase = "split" | InternationalPhase;

export function readSeasonPhase(): SeasonPhase {
  if (typeof window === "undefined") return "split";
  try {
    const raw = readStorageItem(SEASON_PHASE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : "split";
    if (parsed && typeof parsed === "object") {
      const phase = parsed as Partial<InternationalPhase>;
      if (phase.international && phase.international in INTERNATIONAL_FORMATS_BY_ID && typeof phase.year === "number") {
        return { international: phase.international, year: phase.year, step: phase.step ?? "preparing" };
      }
    }
  } catch {
    // ignorat: valoare stricată → split
  }
  return "split";
}

const INTERNATIONAL_FORMATS_BY_ID: Record<InternationalId, true> = { "first-stand": true, msi: true, worlds: true };

/** false = nesalvat (memoria plină): pasul rămâne cel de dinainte. */
export function writeSeasonPhase(phase: SeasonPhase): boolean {
  if (typeof window === "undefined") return false;
  if (!safeSetItem(SEASON_PHASE_KEY, JSON.stringify(phase))) return false;
  afterCommit(() => window.dispatchEvent(new Event(SEASON_PHASE_EVENT)));
  return true;
}

/** Turneul de după split-ul dat: Winter → First Stand, Spring → MSI, Summer → Worlds. */
export function getInternationalAfterSplit(info: CurrentSplit): { id: InternationalId; year: number } {
  return { id: INTERNATIONAL_AFTER_SPLIT[info.split], year: info.year };
}

// ─── Înregistrarea turneului ─────────────────────────────────────────────────
export type InternationalFinalsMvp = {
  playerId: string;
  playerName: string;
  teamSlug: string;
  /** Campionul cel mai jucat de el în finală. */
  championId: string | null;
  grade: number;
};

export type InternationalResult = {
  championSlug: string;
  runnerUpSlug: string;
  finalSeriesId: string;
  placements: Placement[];
  regionRanking: InternationalRegion[];
  finalsMvp: InternationalFinalsMvp | null;
};

export type InternationalRecord = { state: InternationalState; result: InternationalResult | null };

export const internationalKey = (id: InternationalId, year: number) => `rift-international-${id}-${year}`;

export function readInternationalRecord(id: InternationalId, year: number): InternationalRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = readStorageItem(internationalKey(id, year));
    return raw ? (JSON.parse(raw) as InternationalRecord) : null;
  } catch {
    return null;
  }
}

export function writeInternationalRecord(record: InternationalRecord): boolean {
  if (typeof window === "undefined") return false;
  return safeSetItem(internationalKey(record.state.id, record.state.year), JSON.stringify(record));
}

/** Turneul cu rezultatele de acum; tragerile la sorți noi se salvează pe loc (aceleași după reîncărcare). */
export function resolveStoredInternational(record: InternationalRecord, seriesState: SeriesState): InternationalView {
  const resolved = resolveInternational(record.state, seriesState);
  if (resolved.drawsChanged) {
    record.state = resolved.state;
    writeInternationalRecord(record);
  }
  return resolved.view;
}

// ─── Locurile din ligi (§4.1) ────────────────────────────────────────────────
/** Locurile din playoff-ul unei ligi, din `rift-series-state` (null cât timp playoff-ul nu s-a terminat). */
export function getRegionPlacings(region: string, seriesState: SeriesState, mode: SplitFormatMode): string[] | null {
  const format = getLeagueFormat(region, mode);
  const schedule = buildRoundRobinSchedule(region, format.regularSeason.legs);
  if (!schedule.every((series) => seriesState[series.id])) return null;
  const order = buildStandings(region, schedule, seriesState, mode).map((row) => row.team.slug);
  const matches = resolveBracket(region, format, order.slice(0, format.bracket.teams), seriesState);
  return getLeaguePlacings(format.bracket, matches, order);
}

/** Toate cele 4 ligi; liga userului cu formatul split-ului ei (o salvare veche poate avea formatul vechi). */
export function readAllPlacings(seriesState: SeriesState, userRegion: string, userMode: SplitFormatMode): LeaguePlacings | null {
  const entries = INTERNATIONAL_REGIONS.map((region) => [region, getRegionPlacings(region, seriesState, region === userRegion ? userMode : "current")] as const);
  if (entries.some(([, placings]) => !placings)) return null;
  return Object.fromEntries(entries) as LeaguePlacings;
}

// ─── Turneele precedente din an ──────────────────────────────────────────────
/**
 * Clasamentul regiunilor de la First Stand (pentru MSI). Salvare începută după First Stand (sau înainte de
 * internaționale): ordinea fixă.
 */
function firstStandRanking(year: number): InternationalRegion[] {
  return readInternationalRecord("first-stand", year)?.result?.regionRanking ?? [...INTERNATIONAL_REGIONS];
}

/**
 * Câștigătoarea și clasamentul de la MSI (pentru Worlds). Fără MSI în salvare: campioana de vară a primei regiuni din
 * ordinea fixă ține locul câștigătoarei MSI, iar clasamentul e ordinea fixă.
 */
function msiOutcome(year: number, placings: LeaguePlacings): MsiOutcome {
  const result = readInternationalRecord("msi", year)?.result;
  if (result) {
    const region = teams.find((team) => team.slug === result.championSlug)?.region as InternationalRegion | undefined;
    if (region) return { champion: { slug: result.championSlug, region }, regionRanking: result.regionRanking };
  }
  const region = INTERNATIONAL_REGIONS[0];
  return { champion: { slug: placings[region][0], region }, regionRanking: [...INTERNATIONAL_REGIONS] };
}

/** Turneul nou, după ce toate ligile au terminat split-ul. */
export function createInternationalRecord(id: InternationalId, year: number, placings: LeaguePlacings): InternationalRecord {
  const state =
    id === "first-stand"
      ? createFirstStand(year, placings)
      : id === "msi"
        ? createMsi(year, placings, firstStandRanking(year))
        : (() => {
            const msi = msiOutcome(year, placings);
            return createWorlds(year, placings, msi.champion, msi.regionRanking);
          })();
  return { state, result: null };
}

/** Calificarea din liga userului (dialogul din §5.1), înainte ca celelalte ligi să termine. */
export function getRegionQualification(id: InternationalId, year: number, region: InternationalRegion, regionPlacings: string[]): QualifiedTeam[] {
  return getRegionQualifyRule(id, year, region)(regionPlacings);
}

/**
 * Regula de calificare a unei ligi (aceeași ca la crearea turneului): din locurile din playoff, echipele calificate.
 * La Worlds include câștigătoarea MSI (exclusă din locurile ligii ei) și locul în plus al regiunii de la MSI.
 * QUALIFICATION_RACE §4.4: pagina „Road to” o aplică pe toate rezultatele posibile ale playoff-ului.
 */
export function getRegionQualifyRule(id: InternationalId, year: number, region: InternationalRegion): (regionPlacings: string[]) => QualifiedTeam[] {
  if (id !== "worlds") return (regionPlacings) => regionQualifiers(id, region, regionPlacings);
  const msi = readMsiOutcome(year);
  // MSI-ul anului e deja jucat; fallback-ul (salvare fără MSI) are nevoie de toate ligile doar când lipsește MSI-ul.
  return (regionPlacings) =>
    regionQualifiers(
      id,
      region,
      regionPlacings,
      msi ?? {
        champion: { slug: region === INTERNATIONAL_REGIONS[0] ? regionPlacings[0] : "", region: INTERNATIONAL_REGIONS[0] },
        regionRanking: [...INTERNATIONAL_REGIONS],
      },
    );
}

/** Câștigătoarea și clasamentul regiunilor de la MSI-ul anului (null dacă salvarea nu are MSI-ul). */
export function readMsiOutcome(year: number): MsiOutcome | null {
  const result = readInternationalRecord("msi", year)?.result;
  const championRegion = result ? (teams.find((team) => team.slug === result.championSlug)?.region as InternationalRegion | undefined) : undefined;
  return result && championRegion ? { champion: { slug: result.championSlug, region: championRegion }, regionRanking: result.regionRanking } : null;
}

/** Clasamentul regiunilor de la First Stand-ul anului (null dacă lipsește: salvare veche). */
export function readFirstStandRanking(year: number): InternationalRegion[] | null {
  return readInternationalRecord("first-stand", year)?.result?.regionRanking ?? null;
}

/** „LCK's 2nd seed”, „MSI champion”, „LEC's 4th seed (MSI extra slot)”. */
export function describeQualifiedTeam(team: QualifiedTeam): string {
  if (team.via === "msi-champion") return "MSI champion";
  const seed = `${team.region.toUpperCase()}'s ${ordinal(team.leagueSeed)} seed`;
  return team.via === "msi-extra" ? `${seed} (MSI extra slot)` : seed;
}

export function ordinal(value: number): string {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  return `${value}${["th", "st", "nd", "rd"][value % 10] ?? "th"}`;
}

// ─── Rezultatul și premiile ──────────────────────────────────────────────────
/** Finals MVP: nota medie cea mai mare în finală, din echipa campioană (§10.1, ca la ligi). */
export function getInternationalFinalsMvp(championSlug: string, finalSeriesId: string): InternationalFinalsMvp | null {
  const rows = readGameLog().filter((row) => row.seriesId === finalSeriesId && row.teamSlug === championSlug);
  const byPlayer = new Map<string, { scores: number[]; champions: Map<string, number> }>();
  for (const row of rows) {
    const entry = byPlayer.get(row.playerId) ?? { scores: [], champions: new Map<string, number>() };
    entry.scores.push(row.score);
    entry.champions.set(row.championId, (entry.champions.get(row.championId) ?? 0) + 1);
    byPlayer.set(row.playerId, entry);
  }
  let best: InternationalFinalsMvp | null = null;
  for (const [playerId, entry] of byPlayer) {
    const grade = entry.scores.reduce((sum, score) => sum + score, 0) / entry.scores.length;
    if (best && grade <= best.grade) continue;
    const championId = [...entry.champions.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    best = {
      playerId,
      playerName: players.find((player) => player.id === playerId)?.name ?? playerId,
      teamSlug: championSlug,
      championId,
      grade,
    };
  }
  return best;
}

/** Rezultatul turneului terminat (null cât timp mai sunt serii). */
export function buildInternationalResult(view: InternationalView): InternationalResult | null {
  if (view.currentPhase !== null || !view.championSlug || !view.runnerUpSlug || !view.finalSeriesId || !view.regionRanking) return null;
  return {
    championSlug: view.championSlug,
    runnerUpSlug: view.runnerUpSlug,
    finalSeriesId: view.finalSeriesId,
    placements: view.placements,
    regionRanking: view.regionRanking,
    finalsMvp: getInternationalFinalsMvp(view.championSlug, view.finalSeriesId),
  };
}

/**
 * §5.4: titlul pe fiecare jucător al câștigătoarei (titularii + cine a jucat pentru ea în turneu) și Finals MVP, cu
 * `league: { type: "international", id }` și anul. `split` = null, ca la premiile reale de la turnee (`PlayerAward`).
 * Idempotent (addAwards nu dublează).
 */
export function recordInternationalAwards(record: InternationalRecord, split: CurrentSplit, save: DraftSave | null) {
  const result = record.result;
  if (!result) return;
  const league = { type: "international" as const, id: record.state.id };
  const championTeam = teams.find((team) => team.slug === result.championSlug);
  const current = splitKey(split.year, split.split);
  const played = readGameLog()
    .filter((row) => row.teamSlug === result.championSlug && row.competition.type === "international" && row.competition.id === league.id && splitKey(row.year, row.split) === current)
    .map((row) => row.playerId);
  const roster = Object.values(championTeam ? save?.updatedTeamRosters?.[championTeam.id] ?? {} : {}) as string[];
  const base = { league, year: record.state.year, split: null, team: result.championSlug };
  const entries: AwardRecord[] = [...new Set([...roster.filter(Boolean), ...played])].map((playerId) => ({ ...base, playerId, award: "champion" }));
  if (result.finalsMvp) entries.push({ ...base, playerId: result.finalsMvp.playerId, award: "finals_mvp" });
  addAwards(entries);
}
