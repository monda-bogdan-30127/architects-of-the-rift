// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.3 — registrul de jucători: jucătorii statici (`players.ts`) plus jucătorii
// creați de user (`customPlayers` din salvare), ca agenți liberi. Toți cititorii din `app` și `components` trec pe aici
// (nu importă `players` direct). Fără jucători creați, `getPlayers()` întoarce chiar lista statică (aceeași instanță,
// aceeași ordine), deci simularea rămâne identică.
//
// Sursa jucătorilor creați:
// - în browser, din salvare, prin cache (`readCached`, golit la orice scriere a salvării);
// - în worker (fără localStorage) și în scripturi: `registerCustomPlayers(...)`, explicit.
//
// Referința simulării (`getBaselinePlayers`, în `players.ts`) nu citește registrul: jucătorii creați nu o mută.

import type { Player } from "@/app/types/player";
import { readCached } from "@/app/utils/storageCache";
import { players as STATIC_PLAYERS } from "./players";

type Registry = { list: readonly Player[]; byId: Map<string, Player> };

const SAVE_KEY = "rift-draft-save";
const REGISTRY_CACHE_KEY = `${SAVE_KEY}#player-registry`;

function buildRegistry(extra: readonly Player[] | null): Registry {
  const list: readonly Player[] = extra?.length ? [...STATIC_PLAYERS, ...extra] : STATIC_PLAYERS;
  return { list, byId: new Map(list.map((player) => [player.id, player])) };
}

const STATIC_REGISTRY = buildRegistry(null);

/** Setat de worker și de scripturi: înlocuiește citirea din salvare (`undefined` = citește salvarea). */
let explicitRegistry: Registry | undefined;

/** Citește jucătorii creați din salvare (browser). Setat de modulul jucătorilor creați; implicit, niciunul. */
let readSavedCustomPlayers: () => readonly Player[] | null = () => null;

/** Modulul jucătorilor creați își înregistrează aici cititorul din salvare (evită un import circular). */
export function setCustomPlayersReader(read: () => readonly Player[] | null) {
  readSavedCustomPlayers = read;
}

/** Worker / scripturi: jucătorii creați de luat în seamă (`null` = niciunul; `undefined` = din nou din salvare). */
export function registerCustomPlayers(list: readonly Player[] | null | undefined) {
  explicitRegistry = list === undefined ? undefined : list?.length ? buildRegistry(list) : STATIC_REGISTRY;
}

function currentRegistry(): Registry {
  if (explicitRegistry) return explicitRegistry;
  if (typeof window === "undefined") return STATIC_REGISTRY;
  return readCached(REGISTRY_CACHE_KEY, () => {
    const extra = readSavedCustomPlayers();
    return extra?.length ? buildRegistry(extra) : STATIC_REGISTRY;
  });
}

/** Toți jucătorii: cei statici, plus jucătorii creați (la final). */
export const getPlayers = (): readonly Player[] => currentRegistry().list;

/** Harta id → jucător (pentru contextele care primesc o hartă). Nu o modifica. */
export const getPlayersById = (): Map<string, Player> => currentRegistry().byId;

export const getPlayerById = (id: string | null | undefined): Player | undefined => (id ? currentRegistry().byId.get(id) : undefined);
