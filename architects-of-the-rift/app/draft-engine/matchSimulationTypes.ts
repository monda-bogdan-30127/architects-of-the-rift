import type { Role } from "@/app/types/champion";

// ─── Phase-level scoring (Upgrade 1: 3-phase simulation) ───────────────────
export type PhaseScore = {
  playerStrength: number;
  championPower: number;
  phaseTotal: number;
};

export type PhaseBreakdown = {
  early: PhaseScore;
  mid: PhaseScore;
  late: PhaseScore;
};

export type TeamPhaseScores = {
  draft: number;
  playerPower: number;
  assignment: number;
  lane: number;
  objectives: number;
  execution: number;
  clutch: number;
  late: number;
  /** FEEDBACK_FIXES §6.1 — momentum și variația (rng), adunate în total. Opționale: salvările vechi nu le au. */
  momentum?: number;
  rng?: number;
  total: number;
  /** Totalul înainte de clamp-uri și rotunjire (= Σ contribuțiilor). */
  totalRaw?: number;
  /** Contribuția fiecărui factor la total, cu ponderile din `buildTeamPhaseScores`. */
  contributions?: Record<OutcomeFactorKey, number>;
  /** FRONTLINE_SIDELANE_NEEDS §2.3: termenul side-lane adăugat în mid și în late (0 fără identitatea side-lane). */
  sideLane?: number;
  /** PLAYTEST_1_FIXES §6 pas 3: termenul „Low damage” pe faze (≤ 0; lipsă / 0 = inactiv). */
  damageTerms?: { early: number; mid: number; late: number };
  phases: PhaseBreakdown;
};

/** FEEDBACK_FIXES §6.1 — factorii rezultatului. */
export type OutcomeFactorKey =
  | "draft" | "players" | "mastery" | "lane" | "objectives" | "execution" | "clutch" | "late"
  | "momentum" | "variance" | "early" | "mid" | "lateFights"
  /** FRONTLINE_SIDELANE_NEEDS §2.3 — doar când una dintre echipe are identitatea side-lane (altfel 0, nu apare). */
  | "sideLane"
  /** PLAYTEST_1_FIXES §6 pas 3 — „Low damage” în simulare; 0 (nu apare) când termenul nu e activ la nicio echipă. */
  | "lowDamage";

export type OutcomeFactor = {
  key: OutcomeFactorKey;
  /** Valoarea factorului pentru fiecare echipă (scorul categoriei / fazei). */
  blue: number;
  red: number;
  /** Contribuția la diferența de total; pozitivă = în favoarea blue. */
  edgeBlue: number;
  /** PLAYER_TRAITS §5.3b — detaliu pe echipă (engleză), de ex. conflictul de resurse la `execution`: „Azir, Jayce, Kalista”. */
  detail?: { blue?: string; red?: string };
};

export type LaneRoleBreakdown = {
  role: Role;
  blueChampionId: string | null;
  redChampionId: string | null;
  bluePlayerId: string | null;
  redPlayerId: string | null;
  blueScore: number;
  redScore: number;
  volatility: number;
  note: string;
};

export type LanePhaseResult = {
  blueScore: number;
  redScore: number;
  volatility: number;
  roles: LaneRoleBreakdown[];
};

export type PlayerGameScore = {
  side: "blue" | "red";
  role: Role;
  playerId: string;
  playerName: string;
  championId: string;
  championName: string;
  score: number;
  laneScore: number;
  draftFit: number;
  clutch: number;
  impact: number;
  stability: number;
  carryFactor: number;
  mistakeRisk: number;
  note: string;
  kills: number;
  deaths: number;
  assists: number;
  kda: number;
  /** PLAYTEST_1_FIXES §11: kill-uri din evenimente 1v1 (solo kill). */
  soloKills?: number;
};

export type MatchFlowLabel =
  | "stomp"
  | "controlled"
  | "back-and-forth"
  | "comeback"
  | "late-decider";

export type MatchProfile = "snowball" | "standard" | "scaling";

export type FullMatchSimulationResult = {
  winnerSide: "blue" | "red";
  blueTeamSlug: string;
  redTeamSlug: string;
  seriesScoreBlue: number;
  seriesScoreRed: number;
  blueDraftScore: number;
  redDraftScore: number;
  bluePlayerPower: number;
  redPlayerPower: number;
  blueTotal: number;
  redTotal: number;
  bluePhaseScores: TeamPhaseScores;
  redPhaseScores: TeamPhaseScores;
  closeness: number;
  volatility: number;
  flow: MatchFlowLabel;
  matchProfile: MatchProfile;
  reason: string;
  lane: LanePhaseResult;
  playerScores: PlayerGameScore[];
  mvpPlayerId: string | null;
  gameLength: string;
  /** FEEDBACK_FIXES §6.1 — ce a decis meciul (opțional: salvările vechi nu îl au). */
  outcomeFactors?: OutcomeFactor[];
};