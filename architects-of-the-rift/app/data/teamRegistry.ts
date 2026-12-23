// GAME_SETUP §6.2 — registrul de echipe: echipele statice (`teams.ts`) plus echipa creată de user, din salvare.
// Toți cititorii din `app` și `components` trec pe aici (nu importă `teams` direct), ca echipa creată să apară
// peste tot. Fără echipă creată, `getTeams()` întoarce chiar lista statică (aceeași instanță, aceeași ordine).
//
// Sursa echipei create:
// - în browser, `rift-draft-save.customTeam`, citit prin cache (`readCached`, golit la orice scriere a salvării);
// - în worker (fără localStorage) și în scripturi: `registerCustomTeam(...)`, explicit.

import type { DraftSave } from "@/app/draft-engine/draftTypes";
import type { Team } from "@/app/types/team";
import { readStorageItem } from "@/app/utils/safeStorage";
import { readCached } from "@/app/utils/storageCache";
import { teams as STATIC_TEAMS } from "./teams";

/** `id` = `slug`, fix: codul folosește ambele ca chei (ex. `updatedTeamRosters`). */
export const CUSTOM_TEAM_ID = "custom-team";
/**
 * `logo`-ul echipei create: nu e o cale, ci un marcaj recunoscut de TeamLogo (logo-ul încărcat din
 * `rift-custom-team-logo`, sau badge-ul cu abrevierea). Merge și unde se copiază doar `{ logo, abbreviation }`.
 */
export const CUSTOM_TEAM_LOGO = "custom-team:logo";

export type CustomTeamDefinition = NonNullable<DraftSave["customTeam"]>;

type Registry = { list: readonly Team[]; bySlug: ReadonlyMap<string, Team>; byId: ReadonlyMap<string, Team> };

const SAVE_KEY = "rift-draft-save";
const REGISTRY_CACHE_KEY = `${SAVE_KEY}#team-registry`;

/** Echipa creată ca `Team`: ultima din ligă, fără identitate (stil neutru). */
export function makeCustomTeam(definition: CustomTeamDefinition): Team {
  const lastSortOrder = Math.max(0, ...STATIC_TEAMS.filter((team) => team.region === definition.region).map((team) => team.sortOrder));
  return {
    id: CUSTOM_TEAM_ID,
    slug: CUSTOM_TEAM_ID,
    name: definition.name,
    abbreviation: definition.abbreviation,
    region: definition.region,
    logo: CUSTOM_TEAM_LOGO,
    sortOrder: lastSortOrder + 1,
    color: definition.color,
    isCustom: true,
  };
}

function buildRegistry(definition: CustomTeamDefinition | null): Registry {
  const list: readonly Team[] = definition ? [...STATIC_TEAMS, makeCustomTeam(definition)] : STATIC_TEAMS;
  return {
    list,
    bySlug: new Map(list.map((team) => [team.slug, team])),
    byId: new Map(list.map((team) => [team.id, team])),
  };
}

const STATIC_REGISTRY = buildRegistry(null);

/** Setat de worker și de scripturi: înlocuiește citirea din localStorage (`undefined` = citește salvarea). */
let explicitRegistry: Registry | undefined;

/** Worker / scripturi: echipa creată de luat în seamă (`null` = niciuna; `undefined` = din nou din salvare). */
export function registerCustomTeam(definition: CustomTeamDefinition | null | undefined) {
  explicitRegistry = definition === undefined ? undefined : definition ? buildRegistry(definition) : STATIC_REGISTRY;
}

function readCustomTeamDefinition(): CustomTeamDefinition | null {
  const raw = readStorageItem(SAVE_KEY);
  if (!raw || !raw.includes('"customTeam"')) return null;
  try {
    const custom = (JSON.parse(raw) as Partial<DraftSave>).customTeam;
    return custom && typeof custom.name === "string" && typeof custom.region === "string" ? custom : null;
  } catch {
    return null;
  }
}

function currentRegistry(): Registry {
  if (explicitRegistry) return explicitRegistry;
  if (typeof window === "undefined") return STATIC_REGISTRY;
  return readCached(REGISTRY_CACHE_KEY, () => {
    const definition = readCustomTeamDefinition();
    return definition ? buildRegistry(definition) : STATIC_REGISTRY;
  });
}

/** Toate echipele: cele statice, plus echipa creată (ultima). */
export const getTeams = (): readonly Team[] => currentRegistry().list;

export const getTeamBySlug = (slug: string | null | undefined): Team | undefined => (slug ? currentRegistry().bySlug.get(slug) : undefined);

export const getTeamById = (id: string | null | undefined): Team | undefined => (id ? currentRegistry().byId.get(id) : undefined);

/** Echipa după id sau slug (unele locuri le amestecă; la echipele de azi sunt egale). */
export const findTeam = (key: string | null | undefined): Team | undefined => getTeamBySlug(key) ?? getTeamById(key);

/**
 * GAME_SETUP R1 — culoarea echipei create, ca accent (clasament, program, draft), și când echipa are logo încărcat.
 * Merge și pe obiecte copiate parțial (doar `slug` sau doar `logo`). `undefined` pentru celelalte echipe.
 */
export function getCustomTeamAccent(team: { slug?: string; id?: string; logo?: string } | null | undefined): string | undefined {
  if (!team || (team.slug !== CUSTOM_TEAM_ID && team.id !== CUSTOM_TEAM_ID && team.logo !== CUSTOM_TEAM_LOGO)) return undefined;
  return getTeamBySlug(CUSTOM_TEAM_ID)?.color;
}

/** Echipele unei regiuni, în ordinea din ligă (`sortOrder`). */
export const getRegionTeams = (region: string): Team[] =>
  getTeams()
    .filter((team) => team.region === region)
    .sort((a, b) => a.sortOrder - b.sortOrder);

/**
 * Slug-urile din coada unui id de serie („…-<stânga>-<dreapta>”). Slug-ul echipei create are o cratimă
 * (`custom-team`), deci „custom” + „team” se lipesc la loc; pentru celelalte echipe e exact ultimele două bucăți.
 */
export function splitSeriesTeamSlugs(seriesId: string): { left: string; right: string } | null {
  const parts = seriesId.split("-");
  const take = () => {
    const last = parts.pop() ?? "";
    if (`${parts.at(-1)}-${last}` === CUSTOM_TEAM_ID) {
      parts.pop();
      return CUSTOM_TEAM_ID;
    }
    return last;
  };
  if (parts.length < 2) return null;
  const right = take();
  const left = take();
  return { left, right };
}
