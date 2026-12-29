// GAME_SETUP §2: salvarea de la începutul carierei, construită pur din datele statice și alegerile userului (extrasă
// din `handleConfirmReady` din Build Your Roster). O folosesc toate variantele de start și scripturile.

import { getPlayerById, getPlayers } from "@/app/data/playerRegistry";
import { teams } from "@/app/data/teams";
import type { Role } from "@/app/types/champion";
import type { DraftSave } from "./draftTypes";
import type { GameSettings } from "@/app/utils/gameSettings";
import { CUSTOM_TEAM_ID, makeCustomTeam, type CustomTeamDefinition } from "@/app/data/teamRegistry";
import { planCustomTeamReplacements, type ReplacementMove } from "./customTeamReplacements";
import type { CustomPlayerDefinition } from "@/app/utils/customPlayers";
import { FIRST_SPLIT_YEAR } from "@/app/utils/splitHistoryStorage";

const ROLE_ORDER: Role[] = ["top", "jungle", "mid", "adc", "support"];

/** Bugetul de RP pe regiune (Build Your Roster). */
const REGION_BUDGET: Record<string, number> = { lck: 38, lpl: 38, lec: 37, lcs: 37 };
const DEFAULT_BUDGET = 38;

export const getRegionBudget = (region: string): number => REGION_BUDGET[region] ?? DEFAULT_BUDGET;

/** RP-ul folosit de un roster (id-uri pe rol; sloturile goale nu contează). */
export function rosterPointsOf(selection: Partial<Record<Role, string>>): number {
  return ROLE_ORDER.reduce((sum, role) => sum + (getPlayerById(selection[role])?.rosterPoints ?? 0), 0);
}

export type BuildDraftSaveInput = {
  region: string;
  teamSlug: string;
  /** Rosterul userului, id-uri pe rol. */
  selection: Record<Role, string>;
  settings: GameSettings;
  /** GAME_SETUP §6: echipa creată (atunci `teamSlug` = `custom-team`). */
  customTeam?: CustomTeamDefinition;
  /**
   * LEAGUE_EDITOR §B: lumea din editorul de ligă (LEAGUE ROSTERS = Custom). Lipsă = rosterele reale din `players.ts`
   * (salvarea iese exact ca înainte).
   */
  world?: StartingWorld;
  /**
   * LEAGUE_EDITOR §C.3: biblioteca Player Creator, copiată în salvare. Lipsă / goală = fără câmpul `customPlayers`
   * (salvarea iese exact ca înainte).
   */
  customPlayers?: readonly CustomPlayerDefinition[];
};

/** Copia din salvare: `debutYear` = primul an al carierei pentru cei care pornesc într-o echipă (inclusiv a userului). */
function customPlayersField(definitions: readonly CustomPlayerDefinition[] | undefined, rosters: Record<string, Record<Role, string>>): Pick<DraftSave, "customPlayers"> {
  if (!definitions?.length) return {};
  const placed = new Set(Object.values(rosters).flatMap((roster) => Object.values(roster)));
  return {
    customPlayers: definitions.map((definition) => {
      const { debutYear: _ignored, ...copy } = definition;
      void _ignored;
      return placed.has(definition.id) ? { ...copy, debutYear: FIRST_SPLIT_YEAR } : copy;
    }),
  };
}

/** Rosterele echipelor statice și agenții liberi de la care pornește cariera. */
export type StartingWorld = { rosters: Record<string, Record<Role, string>>; freeAgentIds: readonly string[] };

const cloneRosters = (rosters: Record<string, Record<Role, string>>) =>
  Object.fromEntries(Object.entries(rosters).map(([teamId, roster]) => [teamId, { ...roster }])) as Record<string, Record<Role, string>>;

/** Rosterele de pornire ale echipelor statice (id-uri pe rol, "" = slot gol). */
export function getBaseRosters(): Record<string, Record<Role, string>> {
  const rosters: Record<string, Record<Role, string>> = {};
  for (const team of teams) rosters[team.id] = { top: "", jungle: "", mid: "", adc: "", support: "" };
  for (const player of getPlayers()) if (player.teamId !== "free-agent" && rosters[player.teamId]) rosters[player.teamId][player.role] = player.id;
  return rosters;
}

export const getBaseFreeAgentIds = (): string[] => getPlayers().filter((player) => player.teamId === "free-agent").map((player) => player.id);

/** GAME_SETUP §6.4: înlocuitorii pentru rosterul echipei create (dialogul READY, scriptul și salvarea). */
export const planReplacementsForSelection = (selection: Record<Role, string>, world?: StartingWorld): ReplacementMove[] =>
  planCustomTeamReplacements(selection, world ? cloneRosters(world.rosters) : getBaseRosters(), world ? [...world.freeAgentIds] : getBaseFreeAgentIds());

/** GAME_SETUP §6: salvarea cu echipa creată — jucătorii luați sunt înlocuiți de agenți liberi (§6.4). */
function buildCustomTeamSave({ selection, settings, customTeam, world, customPlayers }: BuildDraftSaveInput & { customTeam: CustomTeamDefinition }): DraftSave {
  const team = makeCustomTeam(customTeam);
  const updatedTeamRosters = world ? cloneRosters(world.rosters) : getBaseRosters();
  const freeAgentIds = new Set(world ? world.freeAgentIds : getBaseFreeAgentIds());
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
    ...customPlayersField(customPlayers, updatedTeamRosters),
  };
}

export function buildDraftSave(input: BuildDraftSaveInput): DraftSave {
  if (input.customTeam) {
    if (input.teamSlug !== CUSTOM_TEAM_ID) throw new Error(`buildDraftSave: echipa creată are slug-ul ${CUSTOM_TEAM_ID}`);
    return buildCustomTeamSave({ ...input, customTeam: input.customTeam });
  }
  const { region, teamSlug, selection, settings, world, customPlayers } = input;
  const selectedTeam = teams.find((team) => team.slug === teamSlug);
  if (!selectedTeam) throw new Error(`buildDraftSave: unknown team ${teamSlug}`);

  // Rosterele de pornire ale tuturor echipelor: cele reale, sau lumea din editorul de ligă.
  const originalTeamRosters = world ? cloneRosters(world.rosters) : getBaseRosters();
  const updatedTeamRosters = cloneRosters(originalTeamRosters);
  const originalFreeAgents = new Set(world ? world.freeAgentIds : getBaseFreeAgentIds());
  const freeAgentIds = new Set(originalFreeAgents);
  const originalOwner = new Map<string, string>();
  for (const [teamId, roster] of Object.entries(originalTeamRosters)) for (const role of ROLE_ORDER) if (roster[role]) originalOwner.set(roster[role], teamId);

  // Echipă existentă: schimb direct. Agentul liber ales ia locul, iar titularul plecat devine agent liber; un jucător
  // din altă echipă face schimb cu titularul de pe rolul lui.
  for (const role of ROLE_ORDER) {
    const chosenPlayer = getPlayerById(selection[role]);
    if (!chosenPlayer) continue;
    const outgoingId = originalTeamRosters[selectedTeam.id]?.[role];
    if (!outgoingId) continue;

    updatedTeamRosters[selectedTeam.id][role] = chosenPlayer.id;

    const chosenTeamId = originalOwner.get(chosenPlayer.id);
    if (originalFreeAgents.has(chosenPlayer.id)) {
      freeAgentIds.delete(chosenPlayer.id);
      freeAgentIds.add(outgoingId);
    } else if (chosenTeamId && chosenTeamId !== selectedTeam.id) {
      updatedTeamRosters[chosenTeamId][role] = outgoingId;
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
      top: getPlayerById(selection.top)?.id ?? "",
      jungle: getPlayerById(selection.jungle)?.id ?? "",
      mid: getPlayerById(selection.mid)?.id ?? "",
      adc: getPlayerById(selection.adc)?.id ?? "",
      support: getPlayerById(selection.support)?.id ?? "",
    },
    updatedTeamRosters,
    playerTeamAssignments,
    freeAgentPlayerIds: Array.from(freeAgentIds),
    settings: { ...settings },
    ...customPlayersField(customPlayers, updatedTeamRosters),
  };
}
