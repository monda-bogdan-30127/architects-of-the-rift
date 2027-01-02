// PLAYER_TRAITS — trăsături de jucător cu efect (înlocuiesc `displayTags`, care erau doar afișate).
// Cel mult 2 trait-uri din aceeași familie și cel mult 3 în total. Un trait nu ascunde informație: schimbă cât contează
// informația vizibilă (grade-uri, `resourceDemand`) pentru jucătorul respectiv.

import type { Role } from "./champion";

// used by scripts/trait-inventory.ts
export const PLAYER_TRAIT_IDS = [
  // faza 1: Resources
  "resource_hog", "weakside_ready", "enabler", "roaming_support",
  // faza 2: Draft & Series
  "blind_safe", "counter_specialist", "signature_player", "needs_setup", "self_sufficient",
  "series_adapter", "fast_starter", "matchup_resilient", "lane_dominator", "versatile",
  // faza 3: Macro
  "shotcaller", "follower", "topside_jungler", "botside_jungler",
  // faza 4 se adaugă când se implementează
] as const;
export type PlayerTraitId = (typeof PLAYER_TRAIT_IDS)[number];
export type PlayerTraitFamily = "resources" | "draft" | "macro" | "mental";

export type PlayerTrait = {
  id: PlayerTraitId;
  /** 1 = normal, 2 = puternic (multiplică efectele). */
  intensity: 1 | 2;
  /**
   * De unde vine: setat manual, derivat din stats sau, la cine n-ar avea niciun trait, cel de rezervă
   * (TRAITS_FROM_POOL §5). Doar pentru debug și pentru scriptul de inventar.
   */
  source: "manual" | "derived" | "fallback";
};

export const PLAYER_TRAIT_INFO: Record<
  PlayerTraitId,
  {
    family: PlayerTraitFamily;
    /** Engleză, pentru UI. Explicația e în glosar (app/data/glossary.ts, ONBOARDING §2). */
    label: string;
    /** Trait-uri care nu pot sta împreună. */
    excludes: PlayerTraitId[];
    /** Rolurile pe care trait-ul poate exista (și manual, și derivat). Lipsă = toate. */
    roles?: Role[];
  }
> = {
  resource_hog: {
    family: "resources",
    label: "Resource Hog",
    excludes: ["weakside_ready", "enabler"],
    roles: ["top", "jungle", "mid", "adc"],
  },
  // „Weakside” e un concept de lane (partea pentru care junglerul nu joacă): doar top și botlane.
  weakside_ready: {
    family: "resources",
    label: "Weakside Ready",
    excludes: ["resource_hog", "needs_setup"],
    roles: ["top", "adc"],
  },
  // Un jungler / mid cu puține resurse face setup pentru alții: aceleași efecte de resurse, fără efectul de lane.
  enabler: {
    family: "resources",
    label: "Enabler",
    excludes: ["resource_hog", "needs_setup"],
    roles: ["jungle", "mid"],
  },
  // PLAYTEST_1_FIXES §4.4 — supportul care pleacă de pe linie (mid / jungle) și lasă ADC-ul singur.
  roaming_support: {
    family: "resources",
    label: "Roaming Support",
    excludes: [],
    roles: ["support"],
  },

  // ─── Faza 2: Draft & Series (ordinea de pick, dependența de echipă, evoluția în serie, matchup-ul) ───
  blind_safe: {
    family: "draft",
    label: "Blind-Pick Safe",
    excludes: ["counter_specialist"],
    // NEXT_STEPS 3c: counter-pick / blind-pick contează pe solo lane-uri (1v1); botlane e 2v2, ADC-urile se aleg devreme.
    roles: ["top", "mid"],
  },
  counter_specialist: {
    family: "draft",
    label: "Counter-Pick Specialist",
    excludes: ["blind_safe"],
    // NEXT_STEPS 3c: counter-pick / blind-pick contează pe solo lane-uri (1v1); botlane e 2v2, ADC-urile se aleg devreme.
    roles: ["top", "mid"],
  },
  signature_player: {
    family: "draft",
    label: "Signature Player",
    excludes: ["versatile"],
  },
  needs_setup: {
    family: "draft",
    label: "Needs Setup",
    // „Are nevoie de echipă” contrazice „se descurcă singur pe weakside” / „face setup pentru alții”.
    excludes: ["self_sufficient", "weakside_ready", "enabler"],
    roles: ["top", "jungle", "mid", "adc"],
  },
  self_sufficient: {
    family: "draft",
    label: "Self-Sufficient",
    excludes: ["needs_setup"],
    roles: ["top", "jungle", "mid", "adc"],
  },
  series_adapter: {
    family: "draft",
    label: "Series Adapter",
    excludes: ["fast_starter"],
  },
  fast_starter: {
    family: "draft",
    label: "Fast Starter",
    excludes: ["series_adapter"],
  },
  matchup_resilient: {
    family: "draft",
    label: "Matchup Resilient",
    excludes: ["lane_dominator"],
    roles: ["top", "mid", "adc", "support"],
  },
  lane_dominator: {
    family: "draft",
    label: "Lane Dominator",
    excludes: ["matchup_resilient"],
    roles: ["top", "mid", "adc", "support"],
  },
  // TRAITS_FROM_POOL §4: un pool lat în meciurile reale; pick-urile cu C îl penalizează mai puțin (efectele în commit-ul 3).
  versatile: {
    family: "draft",
    label: "Versatile",
    excludes: ["signature_player"],
  },

  // ─── Faza 3: Macro (shotcalling, partea hărții pe care joacă junglerul) ───
  shotcaller: {
    family: "macro",
    label: "Shotcaller",
    excludes: ["follower"],
  },
  follower: {
    family: "macro",
    label: "Follower",
    excludes: ["shotcaller"],
  },
  // Doar manual: PlayerTendencies nu are un semnal de parte a hărții (vezi playerTraitDerivation).
  topside_jungler: {
    family: "macro",
    label: "Topside Jungler",
    excludes: ["botside_jungler"],
    roles: ["jungle"],
  },
  botside_jungler: {
    family: "macro",
    label: "Botside Jungler",
    excludes: ["topside_jungler"],
    roles: ["jungle"],
  },
};

/** Trait-ul poate exista pe rol? */
export const isTraitAllowedOnRole = (id: PlayerTraitId, role: Role) => !PLAYER_TRAIT_INFO[id].roles || PLAYER_TRAIT_INFO[id].roles!.includes(role);

/** Trait-urile care se bucură de resurse puține (aceleași efecte de resurse în draft, simulare, Spirit). */
export const LOW_RESOURCE_TRAITS: readonly PlayerTraitId[] = ["weakside_ready", "enabler"];

/** Cel mult atâtea trait-uri pe jucător și cel mult atâtea din aceeași familie (§1.1). */
export const MAX_PLAYER_TRAITS = 3;
export const MAX_TRAITS_PER_FAMILY = 2;

/**
 * §3 — se afișează (și au efect) doar trait-urile din familiile cu efecte implementate. Trait-urile celorlalte familii
 * se derivă și se păstrează pe jucător (pentru inventar), dar nu se văd și nu au efect.
 */
export const ACTIVE_TRAIT_FAMILIES: readonly PlayerTraitFamily[] = ["resources", "draft", "macro"];

/**
 * Trait-uri dintr-o familie activă ale căror efecte vin într-un commit ulterior (faza 2, commit 7): până atunci nu se
 * afișează și nu au efect, ca să nu repetăm etichetele fără efect.
 */
// TRAITS_FROM_POOL §4: `versatile` se derivă din commit-ul 2; efectele (în spatele unui flag) vin în commit-ul 3.
const PENDING_TRAITS: readonly PlayerTraitId[] = ["versatile"];

export const isActiveTraitId = (id: PlayerTraitId) => ACTIVE_TRAIT_FAMILIES.includes(PLAYER_TRAIT_INFO[id].family) && !PENDING_TRAITS.includes(id);
export const isActiveTrait = (trait: PlayerTrait) => isActiveTraitId(trait.id);
