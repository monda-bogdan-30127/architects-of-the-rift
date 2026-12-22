// GAME_SETUP §2: salvarea de la începutul carierei, construită pur din datele statice și alegerile userului (extrasă
// din `handleConfirmReady` din Build Your Roster). O folosesc toate variantele de start și scripturile.

import { players } from "@/app/data/players";
import { teams } from "@/app/data/teams";
import type { Player } from "@/app/types/player";
import type { Role } from "@/app/types/champion";
import type { DraftSave } from "./draftTypes";
import type { GameSettings } from "@/app/utils/gameSettings";

const ROLE_ORDER: Role[] = ["top", "jungle", "mid", "adc", "support"];

/** Bugetul de RP pe regiune (Build Your Roster). */
const REGION_BUDGET: Record<string, number> = { lck: 38, lpl: 38, lec: 37, lcs: 37 };
const DEFAULT_BUDGET = 38;

export const getRegionBudget = (region: string): number => REGION_BUDGET[region] ?? DEFAULT_BUDGET;

/** RP-ul folosit de un roster (id-uri pe rol; sloturile goale nu contează). */
export function rosterPointsOf(selection: Partial<Record<Role, string>>): number {
  return ROLE_ORDER.reduce((sum, role) => sum + (players.find((player) => player.id === selection[role])?.rosterPoints ?? 0), 0);
}

export type BuildDraftSaveInput = {
  region: string;
  teamSlug: string;
  /** Rosterul userului, id-uri pe rol. */
  selection: Record<Role, string>;
  settings: GameSettings;
};

export function buildDraftSave({ region, teamSlug, selection, settings }: BuildDraftSaveInput): DraftSave {
  const selectedTeam = teams.find((team) => team.slug === teamSlug);
  if (!selectedTeam) throw new Error(`buildDraftSave: unknown team ${teamSlug}`);
  const playersById = new Map(players.map((player) => [player.id, player]));

  // Rosterele inițiale ale tuturor echipelor.
  const originalTeamRosters: Record<string, Partial<Record<Role, Player>>> = {};
  for (const team of teams) originalTeamRosters[team.id] = {};
  for (const player of players) {
    if (player.teamId === "free-agent") continue;
    originalTeamRosters[player.teamId] = { ...originalTeamRosters[player.teamId], [player.role]: player };
  }

  const updatedTeamRosters: Record<string, Record<Role, string>> = {};
  for (const team of teams) {
    const original = originalTeamRosters[team.id];
    updatedTeamRosters[team.id] = {
      top: original.top?.id ?? "",
      jungle: original.jungle?.id ?? "",
      mid: original.mid?.id ?? "",
      adc: original.adc?.id ?? "",
      support: original.support?.id ?? "",
    };
  }

  const freeAgentIds = new Set(players.filter((player) => player.teamId === "free-agent").map((player) => player.id));

  // Echipă existentă: schimb direct. Agentul liber ales ia locul, iar titularul plecat devine agent liber; un jucător
  // din altă echipă face schimb cu titularul de pe rolul lui.
  for (const role of ROLE_ORDER) {
    const chosenPlayer = playersById.get(selection[role]);
    if (!chosenPlayer) continue;
    const outgoingPlayer = originalTeamRosters[selectedTeam.id]?.[role];
    if (!outgoingPlayer) continue;

    updatedTeamRosters[selectedTeam.id][role] = chosenPlayer.id;

    if (chosenPlayer.teamId === "free-agent") {
      freeAgentIds.delete(chosenPlayer.id);
      freeAgentIds.add(outgoingPlayer.id);
    } else if (chosenPlayer.teamId !== selectedTeam.id) {
      updatedTeamRosters[chosenPlayer.teamId][role] = outgoingPlayer.id;
    }
  }

  const playerTeamAssignments: Record<string, string> = {};
  for (const team of teams) {
    for (const role of ROLE_ORDER) {
      const playerId = updatedTeamRosters[team.id][role];
      if (playerId) playerTeamAssignments[playerId] = team.id;
    }
  }
  for (const freeAgentId of freeAgentIds) playerTeamAssignments[freeAgentId] = "free-agent";

  const usedBudget = rosterPointsOf(selection);
  return {
    region,
    controlledTeamSlug: selectedTeam.slug,
    budget: usedBudget,
    leftRp: getRegionBudget(region) - usedBudget,
    roster: {
      top: playersById.get(selection.top)?.id ?? "",
      jungle: playersById.get(selection.jungle)?.id ?? "",
      mid: playersById.get(selection.mid)?.id ?? "",
      adc: playersById.get(selection.adc)?.id ?? "",
      support: playersById.get(selection.support)?.id ?? "",
    },
    updatedTeamRosters,
    playerTeamAssignments,
    freeAgentPlayerIds: Array.from(freeAgentIds),
    settings: { ...settings },
  };
}
