// ═══════════════════════════════════════════════════════════════════════════
// Player Spirit Storage
//
// Pure I/O layer: read/write/init/reset.  No business logic — that lives in
// playerSpiritEngine.ts.  History is capped at 150 events.
//
// FILE: app/draft-engine/playerSpiritStorage.ts
// ═══════════════════════════════════════════════════════════════════════════

import {
  SPIRIT_SCORE_MODIFIERS,
  SPIRIT_VARIANCE_FACTORS,
  SPIRIT_LABELS,
  type PlayerSpiritStore,
  type SpiritEvent,
  type PlayerStreaks,
  type FatigueLevel,
  type PlayerSpiritStatus,
  type SpiritLabel,
  type SpiritLabelConfig,
} from "@/app/types/spirit";
import { safeSetItem, readStorageItem } from "@/app/utils/safeStorage";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";
import { SPLIT_ORDER, type CurrentSplit } from "@/app/utils/splitHistoryStorage";

// ─── Constants ──────────────────────────────────────────────────────────────

const SPIRIT_STORAGE_KEY = "rift-player-spirit";
const SPIRIT_HISTORY_CAP = 150;
export const SPIRIT_INITIAL_VALUE = 65;
export const SPIRIT_MIN = 10;
export const SPIRIT_MAX = 100;

// ─── Defaults ───────────────────────────────────────────────────────────────

function emptyStreaks(): PlayerStreaks {
  return {
    offComfortGames: 0,
    seriesWins: 0,
    seriesLosses: 0,
  };
}

export function emptySpiritStatus(): PlayerSpiritStatus {
  return { gamesPlayed: 0, seriesInRow: 0, titles: 0, gameMvps: 0, recentBelow: [], slumpRemaining: 0, lastSlumpSplit: null, talkedSplit: null };
}

function emptyStore(): PlayerSpiritStore {
  return {
    version: 1,
    spirits: {},
    history: [],
    streaks: {},
    leadershipCycleCounter: 0,
    load: {},
    status: {},
    pendingSlump: null,
    lastUpdatedAt: 0,
  };
}

// ─── Normalization (defensive parse) ─────────────────────────────────────────

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeStreaks(raw: unknown): PlayerStreaks {
  if (!raw || typeof raw !== "object") return emptyStreaks();
  const r = raw as Partial<PlayerStreaks>;
  return {
    offComfortGames: isFiniteNumber(r.offComfortGames) ? r.offComfortGames : 0,
    seriesWins:      isFiniteNumber(r.seriesWins)      ? r.seriesWins      : 0,
    seriesLosses:    isFiniteNumber(r.seriesLosses)    ? r.seriesLosses    : 0,
  };
}

function normalizeStatus(raw: unknown): PlayerSpiritStatus {
  const empty = emptySpiritStatus();
  if (!raw || typeof raw !== "object") return empty;
  const r = raw as Partial<PlayerSpiritStatus>;
  const count = (value: unknown) => (isFiniteNumber(value) && value > 0 ? Math.floor(value) : 0);
  return {
    gamesPlayed: count(r.gamesPlayed),
    seriesInRow: count(r.seriesInRow),
    titles: count(r.titles),
    gameMvps: count(r.gameMvps),
    recentBelow: Array.isArray(r.recentBelow) ? r.recentBelow.slice(0, 2).map(Boolean) : [],
    slumpRemaining: count(r.slumpRemaining),
    lastSlumpSplit: isFiniteNumber(r.lastSlumpSplit) ? r.lastSlumpSplit : null,
    talkedSplit: isFiniteNumber(r.talkedSplit) ? r.talkedSplit : null,
  };
}

function normalizeEvent(raw: unknown): SpiritEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<SpiritEvent>;

  if (typeof r.playerId !== "string" || !r.playerId) return null;
  if (!isFiniteNumber(r.delta)) return null;
  if (!isFiniteNumber(r.newValue)) return null;
  if (!isFiniteNumber(r.timestamp)) return null;
  if (typeof r.reason !== "string") return null;

  return {
    timestamp: r.timestamp,
    playerId:  r.playerId,
    delta:     r.delta,
    newValue:  r.newValue,
    reason:    r.reason as SpiritEvent["reason"],
    seriesId:  typeof r.seriesId === "string" ? r.seriesId : undefined,
    details:   typeof r.details  === "string" ? r.details  : undefined,
  };
}

function normalizeSpiritStore(raw: unknown): PlayerSpiritStore {
  if (!raw || typeof raw !== "object") return emptyStore();
  const r = raw as Partial<PlayerSpiritStore>;

  // Spirits map
  const spirits: Record<string, number> = {};
  if (r.spirits && typeof r.spirits === "object") {
    for (const [playerId, value] of Object.entries(r.spirits)) {
      if (typeof playerId === "string" && isFiniteNumber(value)) {
        spirits[playerId] = clamp(Math.round(value), SPIRIT_MIN, SPIRIT_MAX);
      }
    }
  }

  // History (capped at SPIRIT_HISTORY_CAP)
  const history: SpiritEvent[] = [];
  if (Array.isArray(r.history)) {
    for (const entry of r.history) {
      const event = normalizeEvent(entry);
      if (event) history.push(event);
    }
  }
  if (history.length > SPIRIT_HISTORY_CAP) {
    history.splice(0, history.length - SPIRIT_HISTORY_CAP);
  }

  // Streaks map
  const streaks: Record<string, PlayerStreaks> = {};
  if (r.streaks && typeof r.streaks === "object") {
    for (const [playerId, value] of Object.entries(r.streaks)) {
      if (typeof playerId === "string") {
        streaks[playerId] = normalizeStreaks(value);
      }
    }
  }

  // SPIRIT_VOLATILITY §4: oboseala (lipsește în salvările de dinainte → 0)
  const load: Record<string, number> = {};
  if (r.load && typeof r.load === "object") {
    for (const [playerId, value] of Object.entries(r.load)) {
      if (isFiniteNumber(value) && value > 0) load[playerId] = value;
    }
  }

  // SPIRIT_VOLATILITY §5: starea personală și slump-ul neanunțat
  const status: Record<string, PlayerSpiritStatus> = {};
  if (r.status && typeof r.status === "object") {
    for (const [playerId, value] of Object.entries(r.status)) status[playerId] = normalizeStatus(value);
  }
  const pending = r.pendingSlump;
  const pendingSlump =
    pending && typeof pending === "object" && typeof pending.playerId === "string" && typeof pending.seriesId === "string"
      ? { playerId: pending.playerId, seriesId: pending.seriesId }
      : null;

  return {
    version: 1,
    spirits,
    history,
    streaks,
    leadershipCycleCounter: isFiniteNumber(r.leadershipCycleCounter) ? r.leadershipCycleCounter : 0,
    load,
    status,
    pendingSlump,
    lastUpdatedAt:          isFiniteNumber(r.lastUpdatedAt)          ? r.lastUpdatedAt          : 0,
  };
}

// ─── Storage I/O ────────────────────────────────────────────────────────────

function getLocalStorageSafe(): Storage | null {
  if (typeof window === "undefined") return null;
  return window.localStorage ?? null;
}

/** Doar pentru harness (scripts/spirit-impact.ts): Spirit injectat în loc de localStorage. null = normal. */
let spiritStoreOverride: PlayerSpiritStore | null = null;

// used by scripts/spirit-impact.ts
export function setSpiritStoreOverride(store: PlayerSpiritStore | null) {
  spiritStoreOverride = store;
}

export function readSpiritStore(): PlayerSpiritStore {
  if (spiritStoreOverride) return spiritStoreOverride;
  const storage = getLocalStorageSafe();
  if (!storage) return emptyStore();

  const raw = readStorageItem(SPIRIT_STORAGE_KEY);
  if (!raw) return emptyStore();

  try {
    return normalizeSpiritStore(JSON.parse(raw));
  } catch {
    return emptyStore();
  }
}

function writeSpiritStore(store: PlayerSpiritStore): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;

  const normalized = normalizeSpiritStore({
    ...store,
    lastUpdatedAt: Date.now(),
  });

  safeSetItem(SPIRIT_STORAGE_KEY, JSON.stringify(normalized));
}

// ─── Read helpers ───────────────────────────────────────────────────────────

/**
 * Returns the current spirit value for a player.
 * Returns SPIRIT_INITIAL_VALUE (65) if the player has no recorded spirit yet.
 *
 * NOTE: this is a lazy-init read.  Spirits are seeded as they're queried,
 * so newly added players (e.g. through a future transfer window) will start
 * at 65 automatically without needing an explicit init pass.
 */
export function getSpirit(playerId: string): number {
  if (!playerId) return SPIRIT_INITIAL_VALUE;
  const store = readSpiritStore();
  const value = store.spirits[playerId];
  return isFiniteNumber(value) ? value : SPIRIT_INITIAL_VALUE;
}

/**
 * Returns the spirit score modifier (added to the simulated player score
 * in matchSimulator's buildPlayerScores).
 *
 * Returns 0 if controlledTeamSlug is empty / mismatch — spirit only affects
 * players on the user-controlled team.
 */
export function getSpiritScoreModifier(
  playerId: string,
  side: "blue" | "red",
  blueTeamSlug: string,
  redTeamSlug: string,
  controlledTeamSlug: string,
): number {
  if (!controlledTeamSlug) return 0;

  const playerTeamSlug = side === "blue" ? blueTeamSlug : redTeamSlug;
  if (playerTeamSlug !== controlledTeamSlug) return 0;

  const spirit = getSpirit(playerId);

  for (const range of SPIRIT_SCORE_MODIFIERS) {
    if (spirit >= range.min && spirit <= range.max) return range.mod;
  }
  return 0;
}

/**
 * Returns the spirit variance factor (multiplied with mastery variance).
 *
 * Returns 1.0 if not on controlled team.
 */
export function getSpiritVarianceFactor(
  playerId: string,
  side: "blue" | "red",
  blueTeamSlug: string,
  redTeamSlug: string,
  controlledTeamSlug: string,
): number {
  if (!controlledTeamSlug) return 1.0;

  const playerTeamSlug = side === "blue" ? blueTeamSlug : redTeamSlug;
  if (playerTeamSlug !== controlledTeamSlug) return 1.0;

  const spirit = getSpirit(playerId);

  for (const range of SPIRIT_VARIANCE_FACTORS) {
    if (spirit >= range.min && spirit <= range.max) return range.factor;
  }
  return 1.0;
}

// ─── Label helpers ──────────────────────────────────────────────────────────

function getSpiritLabel(spirit: number): SpiritLabel {
  for (const cfg of SPIRIT_LABELS) {
    if (spirit >= cfg.min && spirit <= cfg.max) return cfg.label;
  }
  return "Stable";
}

export function getSpiritLabelConfig(spirit: number): SpiritLabelConfig {
  for (const cfg of SPIRIT_LABELS) {
    if (spirit >= cfg.min && spirit <= cfg.max) return cfg;
  }
  return SPIRIT_LABELS[1]; // Stable fallback
}

// "Feels Motivated" / "Feels Stable" / etc. — used in UI per design.
export function getSpiritFeelsLabel(spirit: number): string {
  return `Feels ${getSpiritLabel(spirit)}`;
}

// ─── Apply deltas (atomic batch write) ──────────────────────────────────────

export type SpiritDeltaInput = {
  playerId: string;
  events: SpiritEvent[];          // events to append (already enriched)
  newSpiritValue: number;          // post-clamp value
  newStreaks: PlayerStreaks;       // updated streak state
  newLoad?: number;                // SPIRIT_VOLATILITY §4 — oboseala după serie (lipsă = neschimbată)
  newStatus?: PlayerSpiritStatus;  // §5 — starea personală după serie
};

/**
 * Atomic application of a batch of deltas.  Used by the engine after a series
 * concludes — all players' spirit changes are persisted in a single write.
 *
 * The `leadershipCycleIncrement` flag should be true if the controlled team
 * was involved in the series, so the cycle counter advances.
 */
export function applySpiritDeltas(
  inputs: SpiritDeltaInput[],
  leadershipCycleIncrement: boolean,
  pendingSlump: PlayerSpiritStore["pendingSlump"] = null,
): void {
  if (inputs.length === 0 && !leadershipCycleIncrement) return;

  const store = readSpiritStore();

  for (const input of inputs) {
    store.spirits[input.playerId] = clamp(input.newSpiritValue, SPIRIT_MIN, SPIRIT_MAX);
    store.streaks[input.playerId] = input.newStreaks;
    if (input.newLoad !== undefined) store.load[input.playerId] = input.newLoad;
    if (input.newStatus) store.status[input.playerId] = input.newStatus;
    for (const event of input.events) {
      store.history.push(event);
    }
  }

  if (leadershipCycleIncrement) {
    store.leadershipCycleCounter += 1;
  }
  // §5.1: dialogul apare o singură dată, pentru ultimul slump început.
  if (pendingSlump) store.pendingSlump = pendingSlump;

  // Cap history at SPIRIT_HISTORY_CAP — drop oldest first.
  if (store.history.length > SPIRIT_HISTORY_CAP) {
    store.history.splice(0, store.history.length - SPIRIT_HISTORY_CAP);
  }

  writeSpiritStore(store);
}

// ─── SPIRIT_VOLATILITY §4: oboseala ─────────────────────────────────────────

export function getFatigueLevel(load: number): FatigueLevel {
  const { medium, high } = DRAFT_THINKING_CONFIG.spirit.fatigue;
  if (load >= high) return "High";
  if (load >= medium) return "Medium";
  return "Low";
}

export function readSpiritLoad(playerId: string): number {
  return readSpiritStore().load[playerId] ?? 0;
}

/**
 * La trecerea în split-ul următor: oboseala scade la jumătate; în anul nou (primul split, după Worlds) ajunge la 0.
 * Se apelează după incrementSplit (dashboard-ul, scripts/spirit-calibration.ts).
 */
export function onSpiritSplitTransition(next: CurrentSplit): void {
  const store = readSpiritStore();
  if (Object.keys(store.load).length === 0 && Object.keys(store.status).length === 0) return;
  const newYear = next.split === SPLIT_ORDER[0];
  for (const playerId of Object.keys(store.load)) {
    store.load[playerId] = newYear ? 0 : store.load[playerId] / 2;
  }
  // §5.2: „serii la rând” se numără în split.
  for (const status of Object.values(store.status)) status.seriesInRow = 0;
  writeSpiritStore(store);
}

// ─── SPIRIT_VOLATILITY §5: starea personală ─────────────────────────────────

export function getSpiritStatus(playerId: string): PlayerSpiritStatus {
  return readSpiritStore().status[playerId] ?? emptySpiritStatus();
}

export function readPendingSlump(): PlayerSpiritStore["pendingSlump"] {
  return readSpiritStore().pendingSlump;
}

export function clearPendingSlump(): void {
  const store = readSpiritStore();
  if (!store.pendingSlump) return;
  store.pendingSlump = null;
  writeSpiritStore(store);
}

// ─── History readers (UI helpers) ───────────────────────────────────────────

export function getSpiritHistoryForPlayer(playerId: string): SpiritEvent[] {
  const store = readSpiritStore();
  return store.history.filter((event) => event.playerId === playerId);
}
