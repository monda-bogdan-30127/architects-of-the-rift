// CLEANUP §7 — funcțiile ajutătoare ale paginii de draft a seriei (mutate din page.tsx, neschimbate).

import { champions } from "@/app/data/champions";
import { players } from "@/app/data/players";
import { mapPicksToRoleOrder, resolveRoleAssignments } from "@/app/draft-engine/draftRoleResolver";
import type { DraftGameState, DraftSave, DraftStep, Side } from "@/app/draft-engine/draftTypes";
import type { Champion, Role } from "@/app/types/champion";

export const ROLE_ORDER: Role[] = ["top", "jungle", "mid", "adc", "support"];

export function getChampionById(id: string) {
  return champions.find((c) => c.id === id) ?? null;
}
export function getPlayerNameById(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  return players.find((p) => p.id === id)?.name;
}
export function championMatchesSearch(champion: Champion, query: string) {
  if (!query.trim()) return true;
  const q = query.trim().toLowerCase();
  return champion.name.toLowerCase().includes(q) || champion.id.toLowerCase().includes(q);
}
export function getRoleLabel(role: Role) {
  if (role === "top") return "TOP";
  if (role === "jungle") return "JUNGLE";
  if (role === "mid") return "MID";
  if (role === "adc") return "ADC";
  return "SUPPORT";
}
export function getSwapLabel(role: Role) {
  if (role === "top") return "SWAP TOP";
  if (role === "jungle") return "SWAP JUNGLE";
  if (role === "mid") return "SWAP MID";
  if (role === "adc") return "SWAP ADC";
  return "SWAP SUPP";
}

export function getTeamRosterFromSources({ team, save }: { team: unknown; save: DraftSave | null }): Partial<Record<Role, string>> {
  if (!team || typeof team !== "object") return {};
  const typedTeam = team as { slug?: string; roster?: Partial<Record<Role, string>> };
  const teamSlug = typedTeam.slug ?? "";
  const baseRoster = typedTeam.roster && typeof typedTeam.roster === "object" ? typedTeam.roster : {};
  if (!save) return baseRoster;
  const updatedRoster = teamSlug ? save.updatedTeamRosters?.[teamSlug] : undefined;
  if (updatedRoster && typeof updatedRoster === "object") return updatedRoster;
  if (teamSlug && save.controlledTeamSlug === teamSlug && save.roster) return save.roster;
  return baseRoster;
}

/**
 * DRAFT_PICK_ORDER_SLOTS §3.1 — ce se afișează în sloturi (ca în pro): în timpul draftului, pick-urile în
 * ordinea în care au fost luate (pick-ul i → slotul i), pentru ambele echipe; după ultimul pick, asignarea
 * salvată (AI: aranjată pe roluri; user: ordinea pick-urilor + swap-urile lui). Asta intră în simulare.
 */
export function getSlotAssignments(savedAssignments: Partial<Record<Role, string>>, picks: string[], swapStage: boolean) {
  if (swapStage && Object.keys(savedAssignments).length > 0) return savedAssignments;
  return mapPicksToRoleOrder(picks);
}

/**
 * Rolurile probabile (din roster + rolurile blocate), folosite doar în calcule (identitate, hover, matchup-uri),
 * nu afișate. Un pick care nu încape (combinație imposibilă) ia primul rol liber.
 */
export function getAnalysisRoles(
  picks: string[],
  roster: Partial<Record<Role, string>>,
  pickRoles: Partial<Record<string, Role>> | undefined
) {
  const assignments = resolveRoleAssignments(picks, roster, pickRoles ?? {});
  const placed = new Set(Object.values(assignments));
  for (const championId of picks) {
    if (placed.has(championId)) continue;
    const openRole = ROLE_ORDER.find((role) => !assignments[role]);
    if (openRole) assignments[openRole] = championId;
  }
  return assignments;
}

export function getPreviewBans(game: DraftGameState, currentStep: DraftStep | null, selectedChampionId: string | null, userSide: Side, isUserTurn: boolean) {
  let bansBlue = [...game.bansBlue];
  let bansRed = [...game.bansRed];
  if (currentStep && selectedChampionId && isUserTurn && currentStep.action === "ban") {
    if (userSide === "blue") bansBlue = [...bansBlue, selectedChampionId];
    if (userSide === "red") bansRed = [...bansRed, selectedChampionId];
  }
  return { bansBlue, bansRed };
}
