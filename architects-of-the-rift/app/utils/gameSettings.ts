// GAME_SETUP §1–§2: setările carierei, alese o dată în /new-game și blocate apoi în salvare (`DraftSave.settings`).
// Cât timp userul e încă în setup, alegerile stau în sessionStorage (`rift-game-setup`), ca Back să le păstreze.

import type { DraftSave } from "@/app/draft-engine/draftTypes";

export type DraftDetail = "medium" | "hard";
export type RosterMode = "draft" | "current";
export type TeamMode = "existing" | "custom";
/** LEAGUE_EDITOR §B.1: rosterele reale, sau editate în editorul de ligă înainte de sezon. */
export type LeagueRosters = "real" | "custom";

/** Ce se salvează în `DraftSave.settings` (TIPS nu: nu se blochează, stă în `rift-onboarding`). */
export type GameSettings = { draftDetail: DraftDetail; rosterMode: RosterMode; budget: boolean; leagueRosters: LeagueRosters };

/** Jocul de dinainte de GAME_SETUP: și valorile pentru salvările vechi, fără `settings`. */
export const DEFAULT_GAME_SETTINGS: GameSettings = { draftDetail: "medium", rosterMode: "draft", budget: true, leagueRosters: "real" };

/** Setările unei salvări; o salvare veche (fără `settings`) le primește pe cele implicite. */
export function getGameSettings(save: Pick<DraftSave, "settings"> | null | undefined): GameSettings {
  const stored = save?.settings;
  return {
    draftDetail: stored?.draftDetail === "hard" ? "hard" : "medium",
    rosterMode: stored?.rosterMode === "current" ? "current" : "draft",
    budget: stored?.budget !== false,
    leagueRosters: stored?.leagueRosters === "custom" ? "custom" : "real",
  };
}

/** „Hard · Budget off” (GAME_SETUP §7); `null` în jocul implicit (Medium cu buget). */
export function describeGameSettings(settings: GameSettings): string | null {
  const parts = [
    settings.draftDetail === "hard" ? "Hard" : null,
    settings.budget ? null : "Budget off",
    settings.leagueRosters === "custom" ? "Custom rosters" : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

// ─── Alegerile din setup ─────────────────────────────────────────────────────

export type SetupChoices = GameSettings & { team: TeamMode; tips: boolean };

export const DEFAULT_SETUP_CHOICES: SetupChoices = { ...DEFAULT_GAME_SETTINGS, team: "existing", tips: true };

export type PresetId = "classic" | "realistic" | "sandbox" | "challenge";

export const GAME_PRESETS: { id: PresetId; label: string; description: string; choices: SetupChoices }[] = [
  { id: "classic", label: "Classic", description: "Draft a new roster within the budget.", choices: DEFAULT_SETUP_CHOICES },
  { id: "realistic", label: "Realistic", description: "Start with the team's real roster.", choices: { ...DEFAULT_SETUP_CHOICES, rosterMode: "current" } },
  { id: "sandbox", label: "Sandbox", description: "Edit every roster. Sign anyone. No budget.", choices: { ...DEFAULT_SETUP_CHOICES, budget: false, leagueRosters: "custom" } },
  { id: "challenge", label: "Challenge", description: "No champion details in the draft. No tips.", choices: { ...DEFAULT_SETUP_CHOICES, draftDetail: "hard", tips: false } },
];

const sameChoices = (a: SetupChoices, b: SetupChoices) =>
  a.draftDetail === b.draftDetail && a.rosterMode === b.rosterMode && a.budget === b.budget && a.team === b.team && a.tips === b.tips &&
  a.leagueRosters === b.leagueRosters;

/** Presetul care se potrivește exact alegerilor; `null` = „Custom”. */
export const matchPreset = (choices: SetupChoices): PresetId | null => GAME_PRESETS.find((preset) => sameChoices(preset.choices, choices))?.id ?? null;

/** Setările de salvat, din alegerile de setup. */
export const settingsFromChoices = (choices: SetupChoices): GameSettings => ({
  draftDetail: choices.draftDetail,
  rosterMode: choices.team === "custom" ? "draft" : choices.rosterMode,
  budget: choices.budget,
  leagueRosters: choices.leagueRosters,
});

const SETUP_KEY = "rift-game-setup";
const setupListeners = new Set<() => void>();
/** Rezerva când sessionStorage nu merge: alegerile trăiesc cât pagina (fără ea, setup-ul s-ar redirecționa în buclă). */
let memoryChoices: string | null = null;

export function subscribeSetupChoices(listener: () => void) {
  setupListeners.add(listener);
  return () => void setupListeners.delete(listener);
}

/** Textul brut din sessionStorage (pentru `useSyncExternalStore`); `null` = setup neînceput. */
export function readSetupChoicesRaw(): string | null {
  try {
    return sessionStorage.getItem(SETUP_KEY) ?? memoryChoices;
  } catch {
    return memoryChoices;
  }
}

export function parseSetupChoices(raw: string | null): SetupChoices | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SetupChoices>;
    return {
      draftDetail: parsed.draftDetail === "hard" ? "hard" : "medium",
      rosterMode: parsed.rosterMode === "current" ? "current" : "draft",
      budget: parsed.budget !== false,
      leagueRosters: parsed.leagueRosters === "custom" ? "custom" : "real",
      team: parsed.team === "custom" ? "custom" : "existing",
      tips: parsed.tips !== false,
    };
  } catch {
    return null;
  }
}

export function writeSetupChoices(choices: SetupChoices) {
  memoryChoices = JSON.stringify(choices);
  try {
    sessionStorage.setItem(SETUP_KEY, JSON.stringify(choices));
  } catch {
    // sessionStorage indisponibil: alegerile rămân doar în pagină.
  }
  setupListeners.forEach((listener) => listener());
}
