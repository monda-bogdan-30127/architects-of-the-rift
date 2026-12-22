// GAME_SETUP §6.1 — formularul echipei create: valorile stau în sessionStorage cât ține setup-ul (Back le păstrează),
// iar validarea compară cu echipele statice (numele și abrevierile trebuie să fie diferite).

import { teams } from "@/app/data/teams";

export type CustomTeamForm = { name: string; abbreviation: string; color: string };

export const CUSTOM_TEAM_PALETTE = [
  "#E84855", "#F9A03F", "#F6D55C", "#2ECC71", "#3CAEA3", "#10E4F9",
  "#3B82F6", "#20639B", "#7B2CBF", "#FF6FB5", "#C8AA6E", "#F4F4F5",
] as const;

export const DEFAULT_CUSTOM_TEAM_FORM: CustomTeamForm = { name: "", abbreviation: "", color: CUSTOM_TEAM_PALETTE[5] };

export const NAME_MIN = 2;
export const NAME_MAX = 24;
export const ABBREVIATION_PATTERN = /^[A-Z0-9]{2,4}$/;

const FORM_KEY = "rift-custom-team-form";
const listeners = new Set<() => void>();

/** Pentru `useSyncExternalStore`: formularul și logo-ul din setup. */
export function subscribeCustomTeamSetup(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const notifyCustomTeamSetup = () => listeners.forEach((listener) => listener());

export function readCustomTeamFormRaw(): string | null {
  try {
    return sessionStorage.getItem(FORM_KEY);
  } catch {
    return null;
  }
}

export function parseCustomTeamForm(raw: string | null): CustomTeamForm | null {
  try {
    const parsed = JSON.parse(raw ?? "null") as Partial<CustomTeamForm> | null;
    if (!parsed) return null;
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      abbreviation: typeof parsed.abbreviation === "string" ? parsed.abbreviation : "",
      color: typeof parsed.color === "string" && /^#[0-9a-f]{6}$/i.test(parsed.color) ? parsed.color : DEFAULT_CUSTOM_TEAM_FORM.color,
    };
  } catch {
    return null;
  }
}

export const readCustomTeamForm = () => parseCustomTeamForm(readCustomTeamFormRaw());

export function writeCustomTeamForm(form: CustomTeamForm) {
  try {
    sessionStorage.setItem(FORM_KEY, JSON.stringify(form));
  } catch {
    // sessionStorage indisponibil: formularul rămâne doar în pagină.
  }
  notifyCustomTeamSetup();
}

/** Abrevierea cum se salvează: majuscule, doar litere și cifre. */
export const normalizeAbbreviation = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);

export type CustomTeamErrors = { name?: string; abbreviation?: string };

export function validateCustomTeamForm(form: CustomTeamForm): CustomTeamErrors {
  const errors: CustomTeamErrors = {};
  const name = form.name.trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) errors.name = `Use ${NAME_MIN}–${NAME_MAX} characters.`;
  else if (teams.some((team) => team.name.toLowerCase() === name.toLowerCase())) errors.name = "Another team already has this name.";
  if (!ABBREVIATION_PATTERN.test(form.abbreviation)) errors.abbreviation = "Use 2–4 letters or digits.";
  else if (teams.some((team) => team.abbreviation.toUpperCase() === form.abbreviation)) errors.abbreviation = "Another team already uses it.";
  return errors;
}
