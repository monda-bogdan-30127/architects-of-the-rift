// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §C.4 — trait-urile alese manual pentru un jucător creat (CUSTOMIZE): cel mult 3,
// doar pe rolurile permise, fără excluderi între ele și cel mult unul pe familie, cu excepția de la jucătorii reali
// (`MAX_DERIVED_PER_FAMILY`): în Macro pot sta împreună shotcaller / follower și partea hărții (jungleri). Doar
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
  type PlayerTraitFamily,
  type PlayerTraitId,
} from "@/app/types/playerTraits";
import { MAX_DERIVED_PER_FAMILY } from "./playerTraitDerivation";

/** Câte trait-uri alese manual pot sta într-o familie: ca la cele derivate, iar în rest unul (commit 6). */
export const manualTraitsPerFamily = (family: PlayerTraitFamily): number => MAX_DERIVED_PER_FAMILY[family] ?? 1;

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
  const sameFamily = chosen.filter((other) => PLAYER_TRAIT_INFO[other]?.family === info.family);
  const limit = manualTraitsPerFamily(info.family);
  if (sameFamily.length >= limit) {
    const names = sameFamily.map((other) => PLAYER_TRAIT_INFO[other].label).join(" and ");
    return limit === 1 ? `One trait per family: ${names} is already chosen.` : `At most ${limit} from this family: ${names} already chosen.`;
  }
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
