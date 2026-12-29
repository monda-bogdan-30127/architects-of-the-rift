// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C — jucătorii creați în Player Creator.
//
// Biblioteca stă în `rift-custom-players` (doar datele) și pozele în `rift-custom-player-photos` (id → data URL WebP
// 128×128). Nu se șterg la New Game. Un jucător se construiește cu aceleași funcții ca jucătorii reali (`createPlayer`):
// seed-ul (găsit de căutarea inversă, `customPlayerSeed.ts`), `bestChampions` = primii 5 după grad, `comfortChampions` =
// cei cu A sau mai bun. Gradele intră în tabelul de masteries fără plafonarea după OVR.

import { champions } from "@/app/data/champions";
import { createPlayer, getBaselinePlayers, players as staticPlayers, type PrimaryAdjustments } from "@/app/data/players";
import { isValidCountryCode, LEAGUE_REGIONS, type LeagueRegion } from "@/app/data/regions";
import type { ChampionMasteryGrade } from "@/app/types/championMastery";
import type { Role } from "@/app/types/champion";
import type { Player, PlayerSeed, PlayerStats } from "@/app/types/player";
import type { PlayerTraitId } from "@/app/types/playerTraits";
import { GRADE_RANK, registerCustomMasteries } from "./championMasteryUtils";
import { assignPlayerTraitsAgainstReference } from "./playerTraitDerivation";
import { readStorageItem, safeSetItem } from "./safeStorage";
import { invalidateStorageCache } from "./storageCache";
import { manualTraitList, sanitizeManualTraits } from "./customPlayerTraits";
import { STAT_KEYS } from "./customPlayerSeed";

export const CUSTOM_PLAYERS_KEY = "rift-custom-players";
export const CUSTOM_PLAYER_PHOTOS_KEY = "rift-custom-player-photos";
export const CUSTOM_PLAYER_ID_PREFIX = "custom-";
export const MAX_CUSTOM_PLAYERS = 24;
export const NAME_MIN = 2;
export const NAME_MAX = 16;
export const STAT_MIN = 10;
export const STAT_MAX = 99;
export const PHOTO_SIDE = 128;
export const PHOTO_MAX_CHARS = 12_000;
export const MIN_ROLE_CHAMPIONS = 3;

export const ROLE_ORDER: Role[] = ["top", "jungle", "mid", "adc", "support"];
export const GRADES: Exclude<ChampionMasteryGrade, "F">[] = ["SS", "S", "A", "B", "C", "D"];

export type CustomGrade = (typeof GRADES)[number];

export type CustomPlayerDefinition = {
  /** `custom-` + un id stabil (nu se poate suprapune peste id-urile reale). */
  id: string;
  name: string;
  role: Role;
  nationalities: string[];
  residentRegions?: LeagueRegion[];
  /** Stats-urile cerute (sliderele); cele reale vin din `seed`. */
  targetStats: PlayerStats;
  seed: PlayerSeed;
  /** §C.2b: corecțiile pe valorile primare peste seed (puncte; lipsă = 0), ca stats-urile să iasă pe țintă. */
  primaryAdjustments: PrimaryAdjustments;
  masteries: Record<string, CustomGrade>;
  /** §C.4: trait-urile alese manual (lipsă = cele automate). */
  manualTraits?: PlayerTraitId[];
  createdAt: number;
  /** §C.3: doar în salvare — anul carierei în care a intrat prima dată într-o echipă (Rookie of the Year). */
  debutYear?: number;
};

export const newCustomPlayerId = (): string =>
  `${CUSTOM_PLAYER_ID_PREFIX}${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, "0")}`;

export const isCustomPlayerId = (id: string) => id.startsWith(CUSTOM_PLAYER_ID_PREFIX);

/**
 * §F: un agent liber pe care o echipă AI îl poate alege singură (de exemplu înlocuitorul din `planCustomTeamReplacements`).
 * Jucătorii creați nu: ajung într-o echipă AI doar dacă îi pune userul acolo, din editorul de ligă.
 */
export const isAiSelectableFreeAgent = (player: Pick<Player, "id">) => !isCustomPlayerId(player.id);

const championIds = new Set(champions.map((champion) => champion.id));
const championById = new Map(champions.map((champion) => [champion.id, champion]));

// ─── Masteries ───────────────────────────────────────────────────────────────

/** Gradele în ordine: grad descrescător, apoi numele campionului. */
export function sortedMasteries(masteries: Record<string, CustomGrade>): [string, CustomGrade][] {
  return Object.entries(masteries)
    .filter(([champion]) => championIds.has(champion))
    .sort(([a, ga], [b, gb]) => GRADE_RANK[gb] - GRADE_RANK[ga] || (championById.get(a)?.name ?? a).localeCompare(championById.get(b)?.name ?? b));
}

/** §C.2: `bestChampions` = primii 5 după grad, `comfortChampions` = cei cu A sau mai bun. */
export function masteryLists(masteries: Record<string, CustomGrade>) {
  const sorted = sortedMasteries(masteries);
  return {
    bestChampions: sorted.slice(0, 5).map(([champion]) => champion),
    comfortChampions: sorted.filter(([, grade]) => GRADE_RANK[grade] >= GRADE_RANK.A).map(([champion]) => champion),
  };
}

/** Pool-ul pe care îl primește `createAdvancedProfile` (același ca în `createPlayer`: best ∪ comfort). */
export function masteryPool(masteries: Record<string, CustomGrade>): string[] {
  const { bestChampions, comfortChampions } = masteryLists(masteries);
  return Array.from(new Set([...bestChampions, ...comfortChampions]));
}

/** Câți campioni de pe rolul jucătorului au B sau mai bun (minimum MIN_ROLE_CHAMPIONS). */
export const roleChampionCount = (role: Role, masteries: Record<string, CustomGrade>) =>
  Object.entries(masteries).filter(([champion, grade]) => GRADE_RANK[grade] >= GRADE_RANK.B && championById.get(champion)?.roles.includes(role)).length;

// ─── Validarea ───────────────────────────────────────────────────────────────

const normalizeName = (name: string) => name.trim().toLowerCase();

/** Problemele formularului (lista goală = se poate salva). `library` = ceilalți jucători creați. */
export function validateCustomPlayer(definition: CustomPlayerDefinition, library: readonly CustomPlayerDefinition[]): string[] {
  const problems: string[] = [];
  const name = definition.name.trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) problems.push(`Name: ${NAME_MIN}–${NAME_MAX} characters.`);
  else if (
    staticPlayers.some((player) => normalizeName(player.name) === normalizeName(name)) ||
    library.some((other) => other.id !== definition.id && normalizeName(other.name) === normalizeName(name))
  ) {
    problems.push("Name: another player already has this name.");
  }
  if (!ROLE_ORDER.includes(definition.role)) problems.push("Pick a role.");
  if (definition.nationalities.length < 1 || definition.nationalities.length > 2 || !definition.nationalities.every(isValidCountryCode)) {
    problems.push("Nationality: pick one or two countries.");
  }
  const count = roleChampionCount(definition.role, definition.masteries);
  if (count < MIN_ROLE_CHAMPIONS) problems.push(`Masteries: at least ${MIN_ROLE_CHAMPIONS} ${definition.role.toUpperCase()} champions at B or better (${count}/${MIN_ROLE_CHAMPIONS}).`);
  return problems;
}

// ─── Jucătorul ───────────────────────────────────────────────────────────────

/**
 * Jucătorul din joc: agent liber, construit cu `createPlayer`, cu gradele înregistrate (fără plafonare). Trait-urile
 * automate se calculează separat (`deriveCustomPlayerTraits`), față de referința simulării.
 */
export function buildCustomPlayer(definition: CustomPlayerDefinition): Player {
  registerCustomMasteries(definition.id, definition.masteries);
  const { bestChampions, comfortChampions } = masteryLists(definition.masteries);
  return createPlayer({
    id: definition.id,
    slug: definition.id,
    name: definition.name.trim(),
    teamId: "free-agent",
    role: definition.role,
    image: "",
    nationalities: [...definition.nationalities],
    ...(definition.residentRegions?.length ? { residentRegions: [...definition.residentRegions] } : {}),
    seed: { ...definition.seed },
    primaryAdjustments: { ...definition.primaryAdjustments },
    bestChampions,
    comfortChampions,
    sortOrder: 100_000,
  });
}

/** §C.4: trait-urile automate, ca la agenții liberi (`assignPlayerTraitsAgainstReference` față de `getBaselinePlayers()`). */
export function deriveCustomPlayerTraits(player: Player) {
  assignPlayerTraitsAgainstReference([player], getBaselinePlayers() as Player[], {}, false);
  return player.traits;
}

// ─── Stocarea ────────────────────────────────────────────────────────────────

const isRole = (value: unknown): value is Role => ROLE_ORDER.includes(value as Role);
const isGrade = (value: unknown): value is CustomGrade => GRADES.includes(value as CustomGrade);
const finite = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

const sanitizeAdjustments = (raw: unknown): PrimaryAdjustments =>
  raw && typeof raw === "object"
    ? (Object.fromEntries(
        Object.entries(raw as Record<string, unknown>).flatMap(([key, value]) =>
          typeof value === "number" && Number.isFinite(value) && value !== 0 ? [[key, Math.max(-89, Math.min(89, Math.round(value)))]] : [],
        ),
      ) as PrimaryAdjustments)
    : {};

/** Un jucător citit din stocare, curățat; `null` dacă nu se poate folosi. */
export function sanitizeCustomPlayer(raw: unknown): CustomPlayerDefinition | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Partial<CustomPlayerDefinition>;
  if (typeof entry.id !== "string" || !isCustomPlayerId(entry.id) || typeof entry.name !== "string" || !isRole(entry.role)) return null;
  const seed = entry.seed as Partial<PlayerSeed> | undefined;
  const target = entry.targetStats as Partial<PlayerStats> | undefined;
  return {
    id: entry.id,
    name: entry.name,
    role: entry.role,
    nationalities: Array.isArray(entry.nationalities) ? entry.nationalities.filter((code): code is string => typeof code === "string").slice(0, 2) : [],
    ...(Array.isArray(entry.residentRegions) ? { residentRegions: entry.residentRegions.filter((region): region is LeagueRegion => LEAGUE_REGIONS.includes(region)) } : {}),
    targetStats: Object.fromEntries(STAT_KEYS.map((key) => [key, finite(target?.[key], 70)])) as PlayerStats,
    seed: {
      execution: finite(seed?.execution, 7),
      mapSense: finite(seed?.mapSense, 7),
      combat: finite(seed?.combat, 7),
      resilience: finite(seed?.resilience, 7),
      stability: finite(seed?.stability, 7),
      gameRead: finite(seed?.gameRead, 7),
    },
    primaryAdjustments: sanitizeAdjustments(entry.primaryAdjustments),
    masteries: Object.fromEntries(Object.entries(entry.masteries ?? {}).filter(([champion, grade]) => championIds.has(champion) && isGrade(grade))) as Record<string, CustomGrade>,
    ...(Array.isArray(entry.manualTraits) ? { manualTraits: entry.manualTraits.filter((id): id is PlayerTraitId => typeof id === "string").slice(0, 3) } : {}),
    createdAt: finite(entry.createdAt, 0),
    ...(typeof entry.debutYear === "number" && Number.isFinite(entry.debutYear) ? { debutYear: entry.debutYear } : {}),
  };
}

export function readCustomPlayerLibrary(): CustomPlayerDefinition[] {
  try {
    const parsed = JSON.parse(readStorageItem(CUSTOM_PLAYERS_KEY) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeCustomPlayer).filter((entry): entry is CustomPlayerDefinition => entry !== null).slice(0, MAX_CUSTOM_PLAYERS);
  } catch {
    return [];
  }
}

/** false = nu s-a putut salva (memoria plină). Registrul de jucători (în Setup, fără salvare) citește biblioteca. */
export function writeCustomPlayerLibrary(library: readonly CustomPlayerDefinition[]): boolean {
  const saved = safeSetItem(CUSTOM_PLAYERS_KEY, JSON.stringify(library));
  invalidateStorageCache(SAVE_KEY);
  return saved;
}

export function readCustomPlayerPhotos(): Record<string, string> {
  try {
    const parsed = JSON.parse(readStorageItem(CUSTOM_PLAYER_PHOTOS_KEY) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].startsWith("data:image/")));
  } catch {
    return {};
  }
}

/** Poza unui jucător (`null` o scoate). false = nu s-a putut salva. */
export function writeCustomPlayerPhoto(id: string, dataUrl: string | null): boolean {
  const photos = readCustomPlayerPhotos();
  if (dataUrl) photos[id] = dataUrl;
  else delete photos[id];
  const saved = safeSetItem(CUSTOM_PLAYER_PHOTOS_KEY, JSON.stringify(photos));
  invalidateStorageCache(SAVE_KEY);
  return saved;
}

// ─── În carieră (§C.3) ───────────────────────────────────────────────────────

const SAVE_KEY = "rift-draft-save";

/**
 * Jucătorul din carieră: ca în formular, cu trait-urile alese manual (dacă există, curățate după reguli) sau cele
 * automate, `debutYear` din salvare și poza (data URL; doar în browser).
 */
export function buildCareerCustomPlayer(definition: CustomPlayerDefinition, photo?: string): Player {
  const player = buildCustomPlayer(definition);
  if (definition.manualTraits) player.traits = manualTraitList(sanitizeManualTraits(definition.role, definition.manualTraits));
  else deriveCustomPlayerTraits(player);
  if (definition.debutYear !== undefined) player.debutYear = definition.debutYear;
  if (photo) player.image = photo;
  return player;
}

export const buildCareerCustomPlayers = (definitions: readonly CustomPlayerDefinition[] | undefined, photos: Record<string, string> = {}): Player[] =>
  (definitions ?? []).map((definition) => buildCareerCustomPlayer(definition, photos[definition.id]));

/** Jucătorii creați dintr-o salvare (citită ca JSON), curățați. */
export const customPlayersOfSave = (save: { customPlayers?: unknown } | null | undefined): CustomPlayerDefinition[] =>
  Array.isArray(save?.customPlayers)
    ? save.customPlayers.map(sanitizeCustomPlayer).filter((entry): entry is CustomPlayerDefinition => entry !== null)
    : [];

let lastBuilt: { key: string; players: Player[] } | null = null;

/**
 * Sursa registrului de jucători în browser: cu o carieră, jucătorii creați din salvare (`customPlayers`, copiați la
 * început; salvările vechi n-au niciunul); fără salvare (Setup, editorul de ligă, Build Your Roster), biblioteca.
 * Aceleași date → aceleași obiecte (cache pe textul lor).
 */
export function readRegistryCustomPlayers(): Player[] | null {
  const rawSave = readStorageItem(SAVE_KEY);
  let definitions: CustomPlayerDefinition[];
  if (rawSave) {
    if (!rawSave.includes('"customPlayers"')) return null;
    try {
      definitions = customPlayersOfSave(JSON.parse(rawSave) as { customPlayers?: unknown });
    } catch {
      return null;
    }
  } else {
    definitions = readCustomPlayerLibrary();
  }
  if (!definitions.length) return null;
  const photos = readCustomPlayerPhotos();
  const key = JSON.stringify(definitions) + JSON.stringify(definitions.map((definition) => photos[definition.id]?.length ?? 0));
  if (lastBuilt?.key !== key) lastBuilt = { key, players: buildCareerCustomPlayers(definitions, photos) };
  // Formularul (Player Creator) înregistrează gradele sub același id: cele din carieră rămân cele valabile.
  else for (const definition of definitions) registerCustomMasteries(definition.id, definition.masteries);
  return lastBuilt.players;
}
