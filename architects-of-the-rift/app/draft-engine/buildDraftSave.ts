// GAME_SETUP §2: salvarea de la începutul carierei, construită pur din datele statice și alegerile userului (extrasă
// din `handleConfirmReady` din Build Your Roster). O folosesc toate variantele de start și scripturile.

import { players } from "@/app/data/players";
import { teams } from "@/app/data/teams";
import type { Player } from "@/app/types/player";
import type { Role } from "@/app/types/champion";
import type { DraftSave } from "./draftTypes";
import type { GameSettings } from "@/app/utils/gameSettings";
import { CUSTOM_TEAM_ID, makeCustomTeam, type CustomTeamDefinition } from "@/app/data/teamRegistry";
import { planCustomTeamReplacements, type ReplacementMove } from "./customTeamReplacements";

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
  /** GAME_SETUP §6: echipa creată (atunci `teamSlug` = `custom-team`). */
  customTeam?: CustomTeamDefinition;
};

/** Rosterele de pornire ale echipelor statice (id-uri pe rol, "" = slot gol). */
export function getBaseRosters(): Record<string, Record<Role, string>> {
  const rosters: Record<string, Record<Role, string>> = {};
  for (const team of teams) rosters[team.id] = { top: "", jungle: "", mid: "", adc: "", support: "" };
  for (const player of players) if (player.teamId !== "free-agent" && rosters[player.teamId]) rosters[player.teamId][player.role] = player.id;
  return rosters;
}

export const getBaseFreeAgentIds = (): string[] => players.filter((player) => player.teamId === "free-agent").map((player) => player.id);

/** GAME_SETUP §6.4: înlocuitorii pentru rosterul echipei create (dialogul READY, scriptul și salvarea). */
export const planReplacementsForSelection = (selection: Record<Role, string>): ReplacementMove[] =>
  planCustomTeamReplacements(selection, getBaseRosters(), getBaseFreeAgentIds());

/** GAME_SETUP §6: salvarea cu echipa creată — jucătorii luați sunt înlocuiți de agenți liberi (§6.4). */
function buildCustomTeamSave({ selection, settings, customTeam }: BuildDraftSaveInput & { customTeam: CustomTeamDefinition }): DraftSave {
  const team = makeCustomTeam(customTeam);
  const updatedTeamRosters = getBaseRosters();
  const freeAgentIds = new Set(getBaseFreeAgentIds());
  for (const playerId of Object.values(selection)) freeAgentIds.delete(playerId);
  for (const move of planCustomTeamReplacements(selection, updatedTeamRosters, freeAgentIds)) {
    updatedTeamRosters[move.teamId][move.role] = move.replacementId;
    freeAgentIds.delete(move.replacementId);
  }
  updatedTeamRosters[team.id] = { ...selection };

  const playerTeamAssignments: Record<string, string> = {};
  for (const [teamId, roster] of Object.entries(updatedTeamRosters)) {
    for (const role of ROLE_ORDER) if (roster[role]) playerTeamAssignments[roster[role]] = teamId;
  }
  for (const freeAgentId of freeAgentIds) playerTeamAssignments[freeAgentId] = "free-agent";

  const usedBudget = rosterPointsOf(selection);
  return {
    region: customTeam.region,
    controlledTeamSlug: team.slug,
    budget: usedBudget,
    leftRp: getRegionBudget(customTeam.region) - usedBudget,
    roster: { ...selection },
    updatedTeamRosters,
    playerTeamAssignments,
    freeAgentPlayerIds: Array.from(freeAgentIds),
    settings: { ...settings },
    customTeam: { ...customTeam },
  };
}

export function buildDraftSave(input: BuildDraftSaveInput): DraftSave {
  if (input.customTeam) {
    if (input.teamSlug !== CUSTOM_TEAM_ID) throw new Error(`buildDraftSave: echipa creată are slug-ul ${CUSTOM_TEAM_ID}`);
    return buildCustomTeamSave({ ...input, customTeam: input.customTeam });
  }
  const { region, teamSlug, selection, settings } = input;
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
