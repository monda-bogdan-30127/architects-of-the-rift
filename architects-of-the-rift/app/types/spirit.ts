// ═══════════════════════════════════════════════════════════════════════════
// Player Spirit System — Types
//
// Spirit represents the morale / mental state of each player on the
// user's controlled team.  Range 10–100, initial 65.
//
// FILE: app/types/spirit.ts
// ═══════════════════════════════════════════════════════════════════════════

// ─── Spirit event reasons ───────────────────────────────────────────────────

export type SpiritReason =
  | "series_win"
  | "series_loss"
  | "sweep_win"          // 2-0 in Bo3 or 3-0 in Bo5
  | "sweep_loss"         // 0-2 in Bo3 or 0-3 in Bo5
  | "close_loss_cushion" // lost 1-2 (Bo3) or 2-3 (Bo5) — fought through
  | "high_score"         // (istoric) notă mare absolută în ≥ 2 jocuri; înlocuit de above_expectations
  | "low_score"          // (istoric) notă mică absolută în ≥ 2 jocuri; înlocuit de below_expectations
  // SPIRIT_VOLATILITY §1 — pragurile relative la nota așteptată a jucătorului (rol + OVR)
  | "above_expectations" // ≥ expected + 1,0 în ≥ 2 jocuri
  | "below_expectations" // ≤ expected − 1,0 în ≥ 2 jocuri
  | "game_mvp"           // awarded Game MVP in a game
  | "series_mvp"         // awarded Series MVP
  | "mvp_loss_cushion"   // Series MVP in a lost series
  | "comfort_picks"      // 2+ games on SS/S/A champion
  | "off_comfort"        // 2+ games on C/D champion (in-series)
  | "off_comfort_streak" // 3 games consecutive on C/D (cross-series)
  | "resilience_win"     // won on a C/D champion
  | "underperform_signature"   // score ≤4.5 on SS/S/A champ
  | "overperform_off_comfort"  // score ≥7.5 on C/D champ
  | "carried_alone_lost" // personal ≥7 avg, teammates ≤5.5 avg, series lost
  | "pool_pressure"      // ≤ 2 A+ available after bans (soft) / 0 A+ (hard)
  | "leadership_boost"   // team leader spirit ≥ 65 → +2
  | "leadership_drain"   // team leader spirit < 45 → -2
  | "win_streak_3"       // 3 consecutive series wins
  | "loss_streak_3"      // 3 consecutive series losses
  // PLAYER_TRAITS §5.2 — trait-urile de resurse
  | "starved_of_resources" // resource_hog cu ≥ 2 jocuri pe campioni cu resourceDemand ≤ 2
  | "playstyle_fulfilled"  // serie câștigată pe stilul trait-ului (hog pe carry, weakside pe cerere mică)
  | "ego_clash"            // serie pierdută cu ≥ 2 resource_hog pe carry-uri
  // PLAYER_TRAITS §7.4 — Draft & Series
  | "left_alone"           // needs_setup cu ≥ 2 jocuri fără setup
  | "well_set_up"          // needs_setup cu ≥ 2 jocuri cu setup, serie câștigată
  | "figured_them_out"     // series_adapter: serie câștigată după ce game 1 a fost pierdut
  | "ran_out_of_steam"     // fast_starter: serie pierdută după ce game 1 a fost câștigat
  // PLAYER_TRAITS §8.3 — Macro
  | "trusted_follower"     // follower: leadership_boost × 1.5
  | "shotcall_ignored"     // shotcaller: serie pierdută, comunicarea medie a echipei < 45
  | "well_supported"       // resource_hog de pe partea junglerului, serie câștigată
  | "neglected"            // resource_hog de pe partea opusă junglerului, serie pierdută
  // SPIRIT_VOLATILITY §2–§4
  | "comfort_zone"         // Spirit ≥ 80 la începutul seriei, nimic personal pozitiv în serie
  | "won_title"            // finală câștigată (titlul ligii sau al unei internaționale), toată echipa
  | "lost_final"           // finală pierdută, toată echipa
  | "tired"                // oboseala High la începutul seriei
  // SPIRIT_VOLATILITY §5 — evenimentele personale
  | "mental_slump"         // slump-ul mental (rar, mare; în afara plafonului)
  | "still_struggling"     // fiecare serie din slump
  | "back_on_track"        // sfârșitul slump-ului
  | "homesick"             // import, la o internațională sau după ≥ 6 serii la rând
  | "criticized"           // star sub așteptări, și în victorii
  | "team_tension"         // doi shotcalleri sau ≥ 2 resource_hog în roster
  | "fan_support"          // după o serie pierdută strâns sau după un slump
  | "milestone"            // al 100-lea joc, primul titlu, primul Game MVP
  // SPIRIT_VOLATILITY §7 — discuția managerului (o dată pe split, fără serie)
  | "talk_good"            // „Had a good talk”
  | "talk_bad"             // „The talk didn't go well”
  // SPIRIT_VOLATILITY, decizia după prima calibrare
  | "series_limit"         // plafonul pe serie, ca rând separat (înainte modifica ultimul eveniment)
  | "balance";             // revenirea spre mijloc: „Finding balance” / „Settling down”

// ─── Spirit label ───────────────────────────────────────────────────────────

export type SpiritLabel =
  | "Motivated"
  | "Stable"
  | "Frustrated"
  | "Unhappy"
  | "On Edge";

// ─── Spirit event (history entry) ───────────────────────────────────────────

export type SpiritEvent = {
  timestamp: number;
  playerId: string;
  delta: number;
  newValue: number;
  reason: SpiritReason;
  seriesId?: string;
  details?: string;       // human-readable, e.g. "Won series 2-0 (sweep)"
};

// ─── Cross-series streak tracking ───────────────────────────────────────────

export type PlayerStreaks = {
  offComfortGames: number;   // consecutive C/D games (cross-series)
  seriesWins: number;        // consecutive series wins
  seriesLosses: number;      // consecutive series losses
};

// ─── Persisted store ────────────────────────────────────────────────────────

export type PlayerSpiritStore = {
  version: 1;
  spirits: Record<string, number>;       // playerId → spirit value
  history: SpiritEvent[];                 // capped at 150
  streaks: Record<string, PlayerStreaks>; // playerId → cross-series state
  leadershipCycleCounter: number;         // incremented per controlled-team series
  /** SPIRIT_VOLATILITY §4: oboseala pe jucător (crește pe serie, la jumătate între split-uri, 0 în anul nou). */
  load: Record<string, number>;
  /** SPIRIT_VOLATILITY §5: starea personală (slump, contoarele pentru evenimente). */
  status: Record<string, PlayerSpiritStatus>;
  /** §5.1: slump-ul început după ultima serie, încă neanunțat userului (dialogul de după serie). */
  pendingSlump: { playerId: string; seriesId: string } | null;
  lastUpdatedAt: number;
};

export type PlayerSpiritStatus = {
  /** Jocurile jucate cu echipa userului (pentru milestone-ul de 100). */
  gamesPlayed: number;
  /** Serii jucate la rând în split (homesick după ≥ 6); 0 la trecerea între split-uri. */
  seriesInRow: number;
  titles: number;
  gameMvps: number;
  /** below_expectations în ultimele serii jucate, cea mai recentă prima (cel mult 2). */
  recentBelow: boolean[];
  /** Seriile rămase din slump; 0 = fără slump. */
  slumpRemaining: number;
  /** Numărul absolut al split-ului în care a început ultimul slump (cooldown 1 an). */
  lastSlumpSplit: number | null;
  /** §7: split-ul (numărul absolut) în care managerul a vorbit cu jucătorul. */
  talkedSplit: number | null;
};

export type FatigueLevel = "Low" | "Medium" | "High";

// ─── Spirit modifier lookup (applied in matchSimulator) ─────────────────────

export const SPIRIT_SCORE_MODIFIERS: { min: number; max: number; mod: number }[] = [
  { min: 80, max: 100, mod: +0.40 },
  // NEXT_STEPS 8 (varianta B): „Stable” (60–79) = 0, ca echipa controlată să pornească (65) la egal cu AI-ul.
  { min: 65, max:  79, mod:  0.00 },
  { min: 50, max:  64, mod:  0.00 },
  { min: 35, max:  49, mod: -0.30 },
  { min: 10, max:  34, mod: -0.60 },
];

// ─── Spirit variance factors (multiplied with mastery variance) ─────────────

export const SPIRIT_VARIANCE_FACTORS: { min: number; max: number; factor: number }[] = [
  { min: 80, max: 100, factor: 0.95 },
  { min: 65, max:  79, factor: 1.00 },
  { min: 50, max:  64, factor: 1.03 },
  { min: 35, max:  49, factor: 1.08 },
  { min: 10, max:  34, factor: 1.15 },
];

// ─── Spirit label config ────────────────────────────────────────────────────

export type SpiritLabelConfig = {
  min: number;
  max: number;
  label: SpiritLabel;
  color: string;
};

export const SPIRIT_LABELS: SpiritLabelConfig[] = [
  { min: 80, max: 100, label: "Motivated",  color: "#4CAF50" },
  { min: 60, max:  79, label: "Stable",     color: "#B0B0B0" },
  { min: 40, max:  59, label: "Frustrated", color: "#FFC107" },
  { min: 20, max:  39, label: "Unhappy",    color: "#FF9800" },
  { min: 10, max:  19, label: "On Edge",    color: "#F44336" },
];