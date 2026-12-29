// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.4 — trait-urile alese manual pentru un jucător creat (CUSTOMIZE): cel mult 3,
// doar pe rolurile permise, fără excluderi între ele și cel mult unul pe familie (ca la atribuirea automată). Doar
// trait-urile din familiile active (cele cu efect, care se și văd). Trait-urile alese au `source: "manual"`, intensity 1,
// și înlocuiesc lista automată.

import type { Role } from "@/app/types/champion";
import {
  isActiveTraitId,
  isTraitAllowedOnRole,
  MAX_PLAYER_TRAITS,
  PLAYER_TRAIT_IDS,
  PLAYER_TRAIT_INFO,
  type PlayerTrait,
  type PlayerTraitId,
} from "@/app/types/playerTraits";

/** Trait-urile pe care le poate alege userul pe rolul dat, în ordinea familiilor. */
export const customizableTraits = (role: Role): PlayerTraitId[] =>
  PLAYER_TRAIT_IDS.filter((id) => isActiveTraitId(id) && isTraitAllowedOnRole(id, role));

/** De ce nu se poate adăuga `id` la `chosen` (engleză, pentru UI); `null` = se poate. */
export function traitBlockReason(role: Role, chosen: readonly PlayerTraitId[], id: PlayerTraitId): string | null {
  if (chosen.includes(id)) return null;
  const info = PLAYER_TRAIT_INFO[id];
  if (!info || !isActiveTraitId(id)) return "This trait can't be chosen.";
  if (!isTraitAllowedOnRole(id, role)) return `Not available on ${role.toUpperCase()}.`;
  if (chosen.length >= MAX_PLAYER_TRAITS) return `At most ${MAX_PLAYER_TRAITS} traits.`;
  const sameFamily = chosen.find((other) => PLAYER_TRAIT_INFO[other]?.family === info.family);
  if (sameFamily) return `One trait per family: ${PLAYER_TRAIT_INFO[sameFamily].label} is already chosen.`;
  const excluded = chosen.find((other) => info.excludes.includes(other) || PLAYER_TRAIT_INFO[other]?.excludes.includes(id));
  if (excluded) return `Can't be combined with ${PLAYER_TRAIT_INFO[excluded].label}.`;
  return null;
}

/** Lista curățată: doar trait-urile valabile pe rol, în ordine, cu regulile de mai sus (restul se scot). */
export function sanitizeManualTraits(role: Role, list: readonly PlayerTraitId[]): PlayerTraitId[] {
  const kept: PlayerTraitId[] = [];
  for (const id of list) if (!kept.includes(id) && traitBlockReason(role, kept, id) === null) kept.push(id);
  return kept;
}

export const manualTraitList = (ids: readonly PlayerTraitId[]): PlayerTrait[] => ids.map((id) => ({ id, intensity: 1, source: "manual" }));
