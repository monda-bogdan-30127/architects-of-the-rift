import type { LeagueRegion } from "@/app/data/regions";
import type { Role } from "./champion";
import type { PlayerTrait } from "./playerTraits";

export type PlayerRating = number;

export type PlayerStats = {
  mec: number;
  mac: number;
  tfg: number;
  clt: number;
  con: number;
  iq: number;
};

export type PlayerSeed = {
  execution: PlayerRating;
  mapSense: PlayerRating;
  combat: PlayerRating;
  resilience: PlayerRating;
  stability: PlayerRating;
  gameRead: PlayerRating;
};

export type PlayerPrimaryStats = {
  mechanics: number;
  laning: number;
  positioning: number;
  skirmishing: number;
  teamfighting: number;
  mapAwareness: number;
  objectiveControl: number;
  rotationTiming: number;
  consistency: number;
  adaptability: number;
  discipline: number;
  clutchFactor: number;
  championPoolSize: number;
  metaReadiness: number;
  blindPickStrength: number;
  counterPickStrength: number;
  aggression: number;
  roamFrequency: number;
  scalingPreference: number;
  playmakingBias: number;
  riskManagement: number;
  currentForm: number;
  patchComfort: number;
};

export type PlayerSubstats = {
  mechanicalExecution: number;
  reactionTime: number;
  laneTrading: number;
  spacing: number;
  comboPrecision: number;
  skirmishInstinct: number;
  teamfightSpacing: number;
  targetSelection: number;
  mapReading: number;
  objectiveSetup: number;
  rotationPlanning: number;
  visionCraft: number;
  metaAdaptation: number;
  blindStability: number;
  counterPrep: number;
  pressureExecution: number;
  disciplineUnderStress: number;
  riskCalibration: number;
  championDepth: number;
  patchIntegration: number;
  roamWindowReading: number;
  carryComfort: number;
  utilityComfort: number;
  styleFlex: number;
};

export type PlayerPlaystyleProfile = {
  carryResourceUsage: number;
  utilityComfort: number;
  playmakingIntent: number;
  scalingOrientation: number;
  laneControlBias: number;
  roamBias: number;
  riskAppetite: number;
  setupDependence: number;
  styleFlex: number;
};

export type PlayerTendencies = {
  invadeFrequency: number;
  towerDiveFrequency: number;
  objectiveContestBias: number;
  splitPushBias: number;
  flankPreference: number;
  safeLanePreference: number;
  laneRevisitBias: number;
  resetDiscipline: number;
};

export type PlayerHiddenTraits = {
  greed: number;
  composure: number;
  leadership: number;
  communication: number;
  volatility: number;
};

export type PlayerAdvancedProfile = {
  seed: PlayerSeed;
  primary: PlayerPrimaryStats;
  substats: PlayerSubstats;
  playstyle: PlayerPlaystyleProfile;
  tendencies: PlayerTendencies;
  hiddenTraits: PlayerHiddenTraits;
};

export type PlayerPhaseSnapshot = {
  laneControl: number;
  skirmish: number;
  stability: number;
  mapPlay: number;
  teamfight: number;
  clutch: number;
};

export type PlayerPhaseProfile = {
  early: PlayerPhaseSnapshot;
  mid: PlayerPhaseSnapshot;
  late: PlayerPhaseSnapshot;
};

export type PlayerArchetypeAffinity = {
  engage: number;
  enchanter: number;
  carry: number;
  tank: number;
  poke: number;
  setup: number;
  utility: number;
  dive: number;
  frontToBack: number;
};

export type PlayerAdaptationProfile = {
  draftFlex: number;
  creativity: number;
  composure: number;
  matchupLearning: number;
};

/** PLAYTEST_1_FIXES §10 — tipul de premiu (din joc și real). */
export type PlayerAwardKind =
  | "champion"
  | "season_mvp"
  | "finals_mvp"
  | "all_pro_1"
  | "all_pro_2"
  | "all_pro_3"
  | "most_potm"
  | "rookie_of_the_year";

/**
 * §10 — un premiu al jucătorului. `league` = competiția: { type: "league", id: "lck" } sau
 * { type: "international", id: "worlds" | "msi" | "first-stand" }. `split` = null la premiile pe an și la turnee.
 * `team` = slug-ul echipei din joc, sau numele echipei când nu există în joc (premiile reale din trecut).
 */
export type PlayerAward = {
  award: PlayerAwardKind;
  league: { type: "league" | "international"; id: string };
  year: number;
  split: string | null;
  team: string;
};

export type Player = {
  id: string;
  slug: string;
  name: string;
  teamId: string;
  role: Role;
  image: string;
  stats: PlayerStats;
  advancedProfile: PlayerAdvancedProfile;
  /** PLAYER_TRAITS — cel mult 3, cel mult unul pe familie (manual din playerProfileOverrides, altfel derivate). */
  traits: PlayerTrait[];
  bestChampions: string[];
  comfortChampions: string[];
  championPool: string[];
  /** ROSTER_IMPORTS_AND_INFO §1.3 — naționalitățile (coduri ISO 3166-1 alpha-2, cel puțin una). */
  nationalities: string[];
  /** §1.4 — regiunile în care jucătorul e rezident (nu ocupă loc de import), indiferent de naționalitate. */
  residentRegions?: LeagueRegion[];
  rosterPoints: number;
  sortOrder: number;
  phaseProfile?: PlayerPhaseProfile;
  archetypeAffinity?: PlayerArchetypeAffinity;
  adaptationProfile?: PlayerAdaptationProfile;
  /** §10.3 — anul primului split în tier 1 (LCK, LPL, LEC, LCS și predecesorii lor). Vine din chatul de date. */
  debutYear?: number;
  /** §10.3 — premiile reale din trecut (doar cele mari). Vin din chatul de date. */
  awards?: PlayerAward[];
};